// =============================================================================
// Plan 89 — YTEC Discord Relay Edge Function (`discord-relay`)
// =============================================================================
// Rack-portable Deno handler supporting:
//   - `poll_galnet`        (cron or Architect): Frontier CMS top-5 deduped by GUID
//   - `post_latest_galnet` (Architect): immediate single latest article post
//   - `refresh_live_boards`(cron or Architect): edit-in-place PATCH with payload_hash
//   - `run_daily_digest`   (cron or Architect): change-only Trade/Ops/BGS summary
//   - `test_route`         (Architect): safe verification ping
//   - `manual_dispatch`    (Architect): contextual previewed embed dispatch
//
// Security:
//   - Webhook URLs are read strictly from server env (`Deno.env.get(secretName)`)
//   - Never accepts raw webhook URLs from client requests
//   - Enforces audience isolation (`public_partner` -> `galnet`/`public_press` only)
//   - Locks `allowed_mentions` to optional single role ID (never `@everyone`/`@here`)
// =============================================================================

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface DiscordRoute {
  id: string;
  slug: string;
  label: string;
  audience: "public_partner" | "ytec_internal";
  feed_kind: string;
  delivery_mode: "event" | "live_board" | "digest";
  language: string;
  webhook_secret_name: string;
  anchor_message_id: string | null;
  mention_role_id: string | null;
  min_interval_seconds: number;
  max_posts_per_24h: number;
  quiet_hours_utc: string | null;
  last_payload_hash: string | null;
  last_dispatched_at: string | null;
  enabled: boolean;
}

interface GalnetArticle {
  guid: string;
  title: string;
  date: string;
  body: string;
  slug: string;
  image?: string;
}

const COLOR_YTEC_BLUE = 0x3b82f6;
const COLOR_AMBER = 0xd97706;
const COLOR_EMERALD = 0x10b981;

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function isWithinQuietHours(spec: string | null, now = new Date()): boolean {
  if (!spec) return false;
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(spec.trim());
  if (!m) return false;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  const cur = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (start <= end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

function buildAllowedMentions(roleId: string | null): { parse: string[]; roles?: string[] } {
  const clean = roleId?.trim();
  if (clean && /^\d{15,22}$/.test(clean)) {
    return { parse: [], roles: [clean] };
  }
  return { parse: [] };
}

function truncateDiscord(text: string, maxLen: number): string {
  const clean = text.replace(/@(everyone|here)/gi, "@\u200b$1").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
}

function isAudienceAllowed(audience: string, feedKind: string): boolean {
  if (audience === "ytec_internal") return true;
  return feedKind === "galnet" || feedKind === "public_press";
}

async function fetchGalnetArticles(language: string, limit = 5): Promise<GalnetArticle[]> {
  const safeLang = /^[a-z]{2}-[A-Z]{2}$/.test(language) ? language : "en-GB";
  const url = `https://cms.zaonce.net/${safeLang}/jsonapi/node/galnet_article?sort=-published_at&page[offset]=0&page[limit]=${limit}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "YKE-Network/DiscordRelay (Plan89)",
        Accept: "application/vnd.api+json, application/json",
      },
    });
    if (!res.ok) {
      throw new Error(`GalNet CMS HTTP ${res.status}`);
    }
    const text = await res.text();
    let parsed: { data?: Array<{ id?: string; attributes?: Record<string, unknown> }> };
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("GalNet CMS returned non-JSON response");
    }
    const rows = Array.isArray(parsed.data) ? parsed.data : [];
    const articles: GalnetArticle[] = [];
    for (const row of rows) {
      const attrs = row.attributes ?? {};
      const guid = String(attrs.field_galnet_guid ?? row.id ?? "").trim();
      const title = String(attrs.title ?? "").trim();
      const date = String(attrs.field_galnet_date ?? "").trim();
      const bodyObj = attrs.body as { value?: string } | string | undefined;
      const rawBody = typeof bodyObj === "string" ? bodyObj : String(bodyObj?.value ?? "");
      const body = rawBody
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<[^>]+>/g, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      const slug = String(attrs.field_slug ?? guid).trim();
      const image = typeof attrs.field_galnet_image === "string" && attrs.field_galnet_image.trim()
        ? `https://hosting.zaonce.net/elite-dangerous/galnet/${attrs.field_galnet_image.trim()}.png`
        : undefined;
      if (guid && title) {
        articles.push({ guid, title, date, body, slug, image });
      }
    }
    return articles;
  } finally {
    clearTimeout(timer);
  }
}

async function sendDiscordWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
  editMessageId?: string | null
): Promise<{ ok: boolean; status: number; messageId: string | null; error?: string }> {
  const base = webhookUrl.replace(/\?.*$/, "");
  const targetUrl = editMessageId
    ? `${base}/messages/${encodeURIComponent(editMessageId)}`
    : `${base}?wait=true`;
  const method = editMessageId ? "PATCH" : "POST";

  const res = await fetch(targetUrl, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    return {
      ok: false,
      status: res.status,
      messageId: null,
      error: `Discord HTTP ${res.status}: ${errText.slice(0, 180)}`,
    };
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return { ok: true, status: res.status, messageId: data.id ?? editMessageId ?? null };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResp({ error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const cronSecret = Deno.env.get("DISCORD_RELAY_CRON_SECRET") ?? "";
  if (!supabaseUrl || !serviceKey) {
    return jsonResp({ error: "Missing Supabase server environment" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  // Authenticate either via internal cron header OR signed-in YTEC Architect JWT
  const reqCron = req.headers.get("x-cron-secret") ?? "";
  let triggeredBy: string | null = null;
  const isCron = Boolean(cronSecret && reqCron && reqCron === cronSecret);

  if (!isCron) {
    const authHeader = req.headers.get("authorization") ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return jsonResp({ error: "Unauthorized" }, 401);
    }
    const userClient = createClient(supabaseUrl, anonKey || serviceKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResp({ error: "Invalid user session" }, 401);
    }
    triggeredBy = userData.user.id;
    const { data: isArch, error: archErr } = await userClient.rpc("is_ytec_architect");
    if (archErr || !isArch) {
      return jsonResp({ error: "Forbidden: YTEC Architect role required" }, 403);
    }
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    route_id?: string;
    payload?: {
      title?: string;
      description?: string;
      fields?: Array<{ name: string; value: string; inline?: boolean }>;
      footer?: string;
      color?: number;
      feed_kind?: string;
      dedupe_key?: string;
    };
  };

  const action = String(body.action ?? "").trim();
  const routeId = body.route_id ? String(body.route_id) : null;

  const loadRoutes = async (filter: { id?: string | null; feedKind?: string; mode?: string; enabledOnly?: boolean }) => {
    let q = adminClient.from("discord_routes").select("*");
    if (filter.id) q = q.eq("id", filter.id);
    if (filter.feedKind) q = q.eq("feed_kind", filter.feedKind);
    if (filter.mode) q = q.eq("delivery_mode", filter.mode);
    if (filter.enabledOnly) q = q.eq("enabled", true);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as DiscordRoute[];
  };

  const logDispatch = async (row: {
    route_id: string;
    dedupe_key: string;
    feed_kind: string;
    delivery_action: "post" | "edit" | "skipped_unchanged" | "skipped_cooldown" | "failed";
    discord_message_id?: string | null;
    http_status?: number | null;
    error_summary?: string | null;
  }) => {
    await adminClient.from("discord_dispatches").insert({
      ...row,
      triggered_by: triggeredBy,
    });
  };

  const checkRateCaps = async (route: DiscordRoute): Promise<string | null> => {
    if (route.min_interval_seconds > 0 && route.last_dispatched_at) {
      const elapsedSec = (Date.now() - new Date(route.last_dispatched_at).getTime()) / 1000;
      if (elapsedSec < route.min_interval_seconds) {
        return `Cooldown active (${Math.ceil(route.min_interval_seconds - elapsedSec)}s remaining)`;
      }
    }
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await adminClient
      .from("discord_dispatches")
      .select("id", { count: "exact", head: true })
      .eq("route_id", route.id)
      .in("delivery_action", ["post", "edit"])
      .gte("created_at", since);
    if ((count ?? 0) >= route.max_posts_per_24h) {
      return `Daily cap reached (${route.max_posts_per_24h}/24h)`;
    }
    return null;
  };

  try {
    if (action === "poll_galnet" || action === "post_latest_galnet") {
      const routes = await loadRoutes({
        id: routeId,
        feedKind: "galnet",
        enabledOnly: action === "poll_galnet",
      });
      const results: Array<{ slug: string; posted: number; status: string }> = [];

      for (const route of routes) {
        const webhookUrl = Deno.env.get(route.webhook_secret_name);
        if (!webhookUrl) {
          results.push({ slug: route.slug, posted: 0, status: `Missing secret ${route.webhook_secret_name}` });
          continue;
        }
        const articles = await fetchGalnetArticles(route.language, action === "post_latest_galnet" ? 1 : 5);
        if (articles.length === 0) {
          results.push({ slug: route.slug, posted: 0, status: "no_articles" });
          continue;
        }

        const { data: existing } = await adminClient
          .from("discord_dispatches")
          .select("dedupe_key")
          .eq("route_id", route.id)
          .eq("delivery_action", "post")
          .order("created_at", { ascending: false })
          .limit(50);

        const seen = new Set((existing ?? []).map((r: { dedupe_key: string }) => r.dedupe_key));
        const isBootstrap = seen.size === 0;
        const candidates = articles
          .filter((a) => !seen.has(`galnet:${route.language}:${a.guid}`))
          .slice(0, isBootstrap ? 1 : 3)
          .reverse();

        let posted = 0;
        for (const art of candidates) {
          const dedupeKey = `galnet:${route.language}:${art.guid}`;
          const embed = {
            title: truncateDiscord(art.title, 250),
            url: `https://community.elitedangerous.com/galnet/uid/${encodeURIComponent(art.guid)}`,
            description: truncateDiscord(art.body, 3800),
            color: COLOR_AMBER,
            footer: { text: `GalNet News · ${art.date || "3312"} · YKE Network Relay` },
            ...(art.image ? { thumbnail: { url: art.image } } : {}),
          };
          const roleMention = route.mention_role_id ? `<@&${route.mention_role_id}>` : undefined;
          const sendRes = await sendDiscordWebhook(webhookUrl, {
            content: roleMention,
            allowed_mentions: buildAllowedMentions(route.mention_role_id),
            embeds: [embed],
          });
          if (sendRes.ok) {
            posted += 1;
            await logDispatch({
              route_id: route.id,
              dedupe_key: dedupeKey,
              feed_kind: "galnet",
              delivery_action: "post",
              discord_message_id: sendRes.messageId,
              http_status: sendRes.status,
            });
            await adminClient
              .from("discord_routes")
              .update({ last_dispatched_at: new Date().toISOString(), updated_at: new Date().toISOString() })
              .eq("id", route.id);
          } else {
            await logDispatch({
              route_id: route.id,
              dedupe_key: `${dedupeKey}:err:${Date.now()}`,
              feed_kind: "galnet",
              delivery_action: "failed",
              http_status: sendRes.status,
              error_summary: sendRes.error,
            });
            if (sendRes.status === 401 || sendRes.status === 404) {
              await adminClient.from("discord_routes").update({ enabled: false }).eq("id", route.id);
            }
          }
        }
        if (posted === 0) {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `galnet:noop:${Date.now()}`,
            feed_kind: "galnet",
            delivery_action: "skipped_unchanged",
          });
        }
        results.push({ slug: route.slug, posted, status: posted > 0 ? "posted" : "unchanged" });
      }
      return jsonResp({ ok: true, action, results });
    }

    if (action === "refresh_live_boards") {
      const routes = await loadRoutes({
        id: routeId,
        mode: "live_board",
        enabledOnly: !routeId,
      });
      const results: Array<{ slug: string; status: string }> = [];

      for (const route of routes) {
        if (!isAudienceAllowed(route.audience, route.feed_kind)) {
          results.push({ slug: route.slug, status: "blocked_audience" });
          continue;
        }
        const webhookUrl = Deno.env.get(route.webhook_secret_name);
        if (!webhookUrl) {
          results.push({ slug: route.slug, status: `missing_secret:${route.webhook_secret_name}` });
          continue;
        }

        // Build concise live board snapshot from Supabase collective tables
        let title = route.label;
        let description = "No active records.";
        if (route.feed_kind === "hauling_board") {
          const { data: depots } = await adminClient
            .from("hip88323_depots")
            .select("station_name, system_name, total_required, total_provided, complete")
            .eq("complete", false)
            .order("updated_at", { ascending: false })
            .limit(8);
          title = "YTEC Trailblazers — Active Hauling Board";
          description =
            depots && depots.length > 0
              ? depots
                  .map((d: { station_name?: string; system_name?: string; total_required?: number; total_provided?: number }) => {
                    const req = Number(d.total_required ?? 0);
                    const prov = Number(d.total_provided ?? 0);
                    const pct = req > 0 ? Math.min(100, Math.round((prov / req) * 100)) : 0;
                    const rem = Math.max(0, req - prov);
                    return `• **${d.station_name ?? "Depot"}** (${d.system_name ?? "HIP 88323"}) — ${pct}% (${rem.toLocaleString()} t remaining)`;
                  })
                  .join("\n")
              : "All tracked Trailblazers construction depots are currently complete.";
        } else if (route.feed_kind === "initiatives_board") {
          const { data: inits } = await adminClient
            .from("squadron_initiatives")
            .select("title, status, progress_pct")
            .in("status", ["active", "planned"])
            .order("updated_at", { ascending: false })
            .limit(8);
          title = "YTEC Squadron Initiatives — Live Mandate Board";
          description =
            inits && inits.length > 0
              ? inits
                  .map((i: { title?: string; status?: string; progress_pct?: number }) =>
                    `• **${i.title ?? "Initiative"}** [${String(i.status ?? "active").toUpperCase()}] — ${Number(i.progress_pct ?? 0)}%`
                  )
                  .join("\n")
              : "No active squadron mandates posted.";
        }

        const payloadHash = await sha256Hex(`${title}\n${description}`);
        if (route.last_payload_hash === payloadHash && route.anchor_message_id) {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `board:${route.slug}:${payloadHash.slice(0, 12)}`,
            feed_kind: route.feed_kind,
            delivery_action: "skipped_unchanged",
          });
          results.push({ slug: route.slug, status: "unchanged" });
          continue;
        }

        const embed = {
          title: truncateDiscord(title, 250),
          description: truncateDiscord(description, 3800),
          color: COLOR_YTEC_BLUE,
          footer: { text: `YKE Network Live Board · Edit-in-Place · Updated ${new Date().toISOString().slice(0, 16)}Z` },
        };

        let sendRes = await sendDiscordWebhook(
          webhookUrl,
          { allowed_mentions: { parse: [] }, embeds: [embed] },
          route.anchor_message_id
        );
        let actionTaken: "post" | "edit" = route.anchor_message_id ? "edit" : "post";

        // Self-heal if anchor message was manually deleted in Discord (404)
        if (!sendRes.ok && sendRes.status === 404 && route.anchor_message_id) {
          sendRes = await sendDiscordWebhook(webhookUrl, { allowed_mentions: { parse: [] }, embeds: [embed] }, null);
          actionTaken = "post";
        }

        if (sendRes.ok) {
          await adminClient
            .from("discord_routes")
            .update({
              anchor_message_id: sendRes.messageId ?? route.anchor_message_id,
              last_payload_hash: payloadHash,
              last_dispatched_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", route.id);
          await logDispatch({
            route_id: route.id,
            dedupe_key: `board:${route.slug}:${Date.now()}`,
            feed_kind: route.feed_kind,
            delivery_action: actionTaken,
            discord_message_id: sendRes.messageId,
            http_status: sendRes.status,
          });
          results.push({ slug: route.slug, status: actionTaken });
        } else {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `board:err:${Date.now()}`,
            feed_kind: route.feed_kind,
            delivery_action: "failed",
            http_status: sendRes.status,
            error_summary: sendRes.error,
          });
          results.push({ slug: route.slug, status: "failed" });
        }
      }
      return jsonResp({ ok: true, action, results });
    }

    if (action === "run_daily_digest") {
      const routes = await loadRoutes({ id: routeId, mode: "digest", enabledOnly: !routeId });
      const results: Array<{ slug: string; status: string }> = [];
      for (const route of routes) {
        if (isWithinQuietHours(route.quiet_hours_utc)) {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `digest:quiet:${Date.now()}`,
            feed_kind: route.feed_kind,
            delivery_action: "skipped_cooldown",
            error_summary: "Quiet hours active",
          });
          results.push({ slug: route.slug, status: "quiet_hours" });
          continue;
        }
        const webhookUrl = Deno.env.get(route.webhook_secret_name);
        if (!webhookUrl) {
          results.push({ slug: route.slug, status: `missing_secret:${route.webhook_secret_name}` });
          continue;
        }
        const dayKey = new Date().toISOString().slice(0, 10);
        const summary = `Daily YTEC operational digest for **${dayKey}** (${route.feed_kind}).`;
        const payloadHash = await sha256Hex(`${dayKey}:${summary}`);
        if (route.last_payload_hash === payloadHash) {
          results.push({ slug: route.slug, status: "unchanged" });
          continue;
        }
        const sendRes = await sendDiscordWebhook(webhookUrl, {
          allowed_mentions: buildAllowedMentions(route.mention_role_id),
          embeds: [
            {
              title: truncateDiscord(route.label, 250),
              description: truncateDiscord(summary, 3800),
              color: COLOR_EMERALD,
              footer: { text: `YKE Network Daily Digest · ${dayKey} UTC` },
            },
          ],
        });
        if (sendRes.ok) {
          await adminClient
            .from("discord_routes")
            .update({
              last_payload_hash: payloadHash,
              last_dispatched_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", route.id);
          await logDispatch({
            route_id: route.id,
            dedupe_key: `digest:${route.slug}:${dayKey}`,
            feed_kind: route.feed_kind,
            delivery_action: "post",
            discord_message_id: sendRes.messageId,
            http_status: sendRes.status,
          });
          results.push({ slug: route.slug, status: "posted" });
        } else {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `digest:err:${Date.now()}`,
            feed_kind: route.feed_kind,
            delivery_action: "failed",
            http_status: sendRes.status,
            error_summary: sendRes.error,
          });
          results.push({ slug: route.slug, status: "failed" });
        }
      }
      return jsonResp({ ok: true, action, results });
    }

    if (action === "test_route" || action === "manual_dispatch") {
      if (!routeId) return jsonResp({ error: "route_id required" }, 400);
      const [route] = await loadRoutes({ id: routeId });
      if (!route) return jsonResp({ error: "Route not found" }, 404);

      const requestedFeedKind = body.payload?.feed_kind ?? route.feed_kind;
      if (!isAudienceAllowed(route.audience, requestedFeedKind)) {
        return jsonResp({ error: "Audience isolation blocked internal feed on public_partner route" }, 403);
      }

      if (action === "manual_dispatch") {
        const capErr = await checkRateCaps(route);
        if (capErr) {
          await logDispatch({
            route_id: route.id,
            dedupe_key: `manual:cap:${Date.now()}`,
            feed_kind: requestedFeedKind,
            delivery_action: "skipped_cooldown",
            error_summary: capErr,
          });
          return jsonResp({ ok: false, error: capErr }, 429);
        }
      }

      const webhookUrl = Deno.env.get(route.webhook_secret_name);
      if (!webhookUrl) {
        return jsonResp({ error: `Server secret ${route.webhook_secret_name} is not configured in Supabase Edge Function secrets.` }, 400);
      }

      const embed =
        action === "test_route"
          ? {
              title: "YKE Network Discord Relay — Connection Verified",
              description: `Route **${route.label}** (\`${route.slug}\`) is wired and respecting **${route.audience}** audience isolation.`,
              color: COLOR_EMERALD,
              footer: { text: "YKE Network · Architect Verification Ping" },
            }
          : {
              title: truncateDiscord(body.payload?.title ?? route.label, 250),
              description: truncateDiscord(body.payload?.description ?? "", 3800),
              fields: (body.payload?.fields ?? []).slice(0, 8).map((f) => ({
                name: truncateDiscord(f.name, 200),
                value: truncateDiscord(f.value, 900),
                inline: Boolean(f.inline),
              })),
              color: body.payload?.color ?? COLOR_YTEC_BLUE,
              footer: { text: truncateDiscord(body.payload?.footer ?? "YKE Network · Squadron Dispatch", 180) },
            };

      const sendRes = await sendDiscordWebhook(webhookUrl, {
        allowed_mentions: buildAllowedMentions(route.mention_role_id),
        embeds: [embed],
      });

      const dedupeKey = body.payload?.dedupe_key?.trim() || `${action}:${route.slug}:${Date.now()}`;
      if (sendRes.ok) {
        await adminClient
          .from("discord_routes")
          .update({ last_dispatched_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", route.id);
        await logDispatch({
          route_id: route.id,
          dedupe_key: dedupeKey,
          feed_kind: requestedFeedKind,
          delivery_action: "post",
          discord_message_id: sendRes.messageId,
          http_status: sendRes.status,
        });
        return jsonResp({ ok: true, action, message_id: sendRes.messageId });
      }
      await logDispatch({
        route_id: route.id,
        dedupe_key: `${dedupeKey}:err:${Date.now()}`,
        feed_kind: requestedFeedKind,
        delivery_action: "failed",
        http_status: sendRes.status,
        error_summary: sendRes.error,
      });
      return jsonResp({ ok: false, error: sendRes.error }, 502);
    }

    return jsonResp({ error: `Unsupported action: ${action}` }, 400);
  } catch (err) {
    return jsonResp({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
