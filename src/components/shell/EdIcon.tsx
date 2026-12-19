import haulingSvg from "../../assets/ed-icons/hauling.svg";
import miningSvg from "../../assets/ed-icons/mining.svg";
import settlementSvg from "../../assets/ed-icons/settlement.svg";
import squadronsSvg from "../../assets/ed-icons/squadrons.svg";
import surfacePortSvg from "../../assets/ed-icons/surface-port.svg";
import universalCartographicsSvg from "../../assets/ed-icons/universal-cartographics.svg";

export type EdIconName =
  | "hauling"
  | "mining"
  | "settlement"
  | "squadrons"
  | "surface-port"
  | "universal-cartographics";

const ICON_MAP: Record<EdIconName, string> = {
  hauling: haulingSvg,
  mining: miningSvg,
  settlement: settlementSvg,
  squadrons: squadronsSvg,
  "surface-port": surfacePortSvg,
  "universal-cartographics": universalCartographicsSvg,
};

interface EdIconProps {
  name: EdIconName;
  size?: number;
  className?: string;
  alt?: string;
}

/**
 * Renders authentic Elite Dangerous vector glyphs cleanly tinted for the monochrome containment shell.
 */
export function EdIcon({
  name,
  size = 16,
  className = "",
  alt = "",
}: EdIconProps) {
  return (
    <img
      src={ICON_MAP[name]}
      alt={alt}
      width={size}
      height={size}
      draggable={false}
      className={`inline-block shrink-0 select-none ${className}`}
      style={{
        width: size,
        height: size,
        filter: "brightness(0) invert(0.92)",
      }}
    />
  );
}
