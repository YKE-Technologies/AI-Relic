---
title: "STEM Reference Vault: NASA Documentation & Major University Science, Technology, Engineering, and Mathematics Sources"
identity: Grok
tags: [research, stem, nasa, astronomy, mathematics, engineering, grok]
related_plans:
  - "[[34-nadir-moonshot-research-synthesis]]"
  - "[[33-nadir-frontier-grade-domain-intelligence]]"
  - "[[35-shell-nadir-ambient-weave-and-zero-ai-mode]]"
updated: 2026-12-27
---

# STEM Reference Vault: NASA & University Sources

> **Identity:** Grok
> **Feeds:** [[34-nadir-moonshot-research-synthesis]] (Plan 34) and [[33-nadir-frontier-grade-domain-intelligence]] (Plan 33), as the broad scientific-inquiry layer under the ML moonshot dossier; also informs [[35-shell-nadir-ambient-weave-and-zero-ai-mode]] (cockpit human factors)
> **Question:** Which authoritative, openly reachable NASA and university STEM sources can ground AI-Relic's orbital physics, astrometry, logistics optimization, systems engineering, and Nadir's scientific corpus?
> **Verification:** Every title and URL below was checked on 2026-12-27 by web search plus a direct fetch of the page (or, where the fetch was refused, a direct download), and titles are quoted as the pages present them. Document numbers (`NASA/SP-2016-6105 Rev 2`, `NASA/SP-20210010952`) were read from the NTRS record metadata. Sources that could not be confirmed were left out. No source code was changed and no builds or tests were run.
> **Pillar key:** **S** = Science, **T** = Technology, **E** = Engineering, **M** = Mathematics.

---

## 1. NASA Official Documentation & Technical Handbooks

| # | Verified title | URL | Pillar | Scope (as verified) | Application to AI-Relic / Nadir |
|---|---|---|---|---|---|
| N1 | **NASA Systems Engineering Handbook** — `NASA/SP-2016-6105 Rev 2`; authors Steven R. Hirshorn, Linda D. Voss, Linda K. Bromley; published 2017-02-17 | https://www.nasa.gov/reference/systems-engineering-handbook/ · NTRS record: https://ntrs.nasa.gov/citations/20170001761 | E | Six chapters: introduction, SE fundamentals, NASA program/project life cycle, system design processes, product realization, crosscutting technical management. Notes Model-Based Systems Engineering and NPR 7123.1. | Lifecycle discipline for the shell/Nadir boundary in Plan 35: requirements, interface definitions, verification gates, and configuration control before any Nadir capability ships. |
| N2 | **JPL Horizons System** (Horizons on-line solar system data and ephemeris computation service, Solar System Dynamics Group, JPL) | https://ssd.jpl.nasa.gov/horizons/ | S / M | Highly accurate ephemerides for asteroids, comets, planetary satellites, planets, the Sun, L1/L2, select spacecraft, and system barycenters. | Gold-standard reference ephemerides for validating AI-Relic's deterministic `f64` orbit propagator and barycentre parent reconstruction against an independent authority. |
| N3 | **NAIF SPICE Toolkit Documentation** | https://naif.jpl.nasa.gov/naif/documentation.html | T / E | Customer-focused documentation shipped with each SPICE Toolkit package (HTML and plain text). | Reference model for separating *data kernels* (ephemerides, orientations, frames) from *computation code* — a clean pattern for AI-Relic's astronomy data packs. |
| N4 | **About SPICE** (NAIF) | https://naif.jpl.nasa.gov/naif/aboutspice.html | T | Index to the SPICE concept, overview, history, missions using SPICE, and development plans. | Background for Nadir explanations of observation geometry, frames, and spacecraft/planet state queries. |
| N5 | **SPICE Time Subsystem** (Required Reading) | https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/FORTRAN/req/time.html | M / T | Time representations: UTC, TAI, leap seconds and the leapseconds kernel, Barycentric Dynamic Time (TDB), the J2000 epoch, Terrestrial Time (TT), and TT–TDB relationship. | Authoritative reference for time-scale handling (UTC vs TDB/TT, J2000 epoch) in journal timestamps and orbital propagation. |
| N6 | **NASA Astrophysics Data System (ADS), now Science Explorer (SciX)** | https://ui.adsabs.harvard.edu/ · launch note: https://ui.adsabs.harvard.edu/blog/scix-launch | S / T | The fetched home page shows SciX, "built on ADS", covering Earth science, planetary science, astrophysics, heliophysics, and NASA-funded biological and physical sciences (39M+ documents). The SciX launch post is dated 29 Sep 2025. | Literature discovery backbone for growing Nadir's verified scientific corpus; citation graph is a natural input to a HippoRAG-style memory graph (Plan 34). |
| N7 | **NASA Exoplanet Archive** (IPAC, Caltech) | https://exoplanetarchive.ipac.caltech.edu/ | S | NASA mission products and exoplanet candidate tables (page shows TESS and Gaia project candidates, JWST products). | Curated planetary/stellar parameters for lore-consistent system descriptions and as a schema example for catalog ingestion. |
| N8 | **NASA Technical Reports Server (NTRS)** | https://ntrs.nasa.gov/ | T / E | Public access to NASA metadata records, full-text documents, images, and videos: conference papers, journal articles, technical reports, patents. | Primary archive for finding NASA technical publications on trajectory design, human factors, and software assurance. |
| N9 | **Planetary Physical Parameters** (JPL Solar System Dynamics) | https://ssd.jpl.nasa.gov/planets/phys_par.html | S / M | Tables of selected physical characteristics of planets and dwarf planets (equatorial radius, mean radius, mass, bulk density, sidereal rotation, etc.). | Reference constants for cross-checking radii, masses, and rotation periods used by the orbital/astrometry engine. |
| N10 | **Planetary Fact Sheets** (NASA Space Science Data Coordinated Archive, NSSDC) | https://nssdc.gsfc.nasa.gov/planetary/planetfact.html | S | Fact sheets for the Sun, planets, Pluto, asteroids, satellites, and rings. | Second independent source for planetary constants; useful for consistency checks and for Nadir citations. |
| N11 | **Basics of Spaceflight** (NASA Science; originally JPL) | https://science.nasa.gov/learn/basics-of-space-flight/ | S / E | Introductory chapters on topics unfamiliar to newcomers to solar-system exploration projects. | Plain-language grounding layer for Nadir explanations aimed at commanders new to orbital mechanics. |
| N12 | **Basics of Spaceflight — Chapter 2: Reference Systems** | https://science.nasa.gov/learn/basics-of-space-flight/chapter2-2/ | S / M | Celestial sphere, declination and right ascension, equinoxes, International Celestial Reference System, HA-DEC vs AZ-EL. | Conceptual basis for coordinate frames and astrometric conventions in the map and system views. |
| N13 | **Basics of Spaceflight — Chapter 3: Gravity & Mechanics** | https://science.nasa.gov/learn/basics-of-space-flight/chapter3-4/ | S / M | How orbits work, orbiting a real planet, periapsis naming, freefall. | Accessible companion to the two-body math in the `f64` engine and to Nadir's orbital Q&A. |
| N14 | **General Mission Analysis Tool (GMAT) Version R2026** (`GSC-19640-1`, NASA Software Catalog) | https://software.nasa.gov/software/GSC-19640-1 | E / T | Described as an enterprise, multi-mission, open source software system for space mission design, optimization, and navigation. | Independent open-source reference implementation to compare propagation and optimization results against; optimization framing informs transfer planning. |
| N15 | **NASA Human Systems Integration Handbook** — `NASA/SP-20210010952`; author Lisa O Rippy (Langley); published 2021-11-01 | https://ntrs.nasa.gov/citations/20210010952 | E | Guidance on Human Systems Integration (HSI); defines a system as hardware, software, humans, data, and processes; companion to NPR 7123.1 and the Systems Engineering Handbook. | Human-factors framing for the cockpit: commander as operator, attention budget, and the Zero-AI opt-out as an HSI requirement rather than a cosmetic setting. |
| N16 | **Human Integration Design Handbook (HIDH)** | https://www.nasa.gov/human-integration-design-handbook/ | E | Companion to NASA-STD-3001 Volume 2; compendium of human space flight history, lessons learned, and design information, with rationale for human-system design standards. | Design rationale for cockpit displays, voice alerts, and the two-layer COVAS audio priority model in Plan 35. |

**NASA count:** 16 verified entries (N1–N16).

---

## 2. Major University STEM References (sorted by university)

### 2.1 California Institute of Technology (Caltech)

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Astronomy** (Caltech Astronomy homepage) | https://www.astro.caltech.edu/ | S | Department homepage; notes IPAC's 40th year and LIGO/Virgo/KAGRA detections. | Entry point to Caltech astronomy resources. |
| **Course Schedule and Weblinks — 2026-2027 Astrophysics Course Schedule** | https://www.astro.caltech.edu/academics/course-schedule-and-weblinks | S | Lists Astrophysics 1 (The Evolving Universe), Astrophysics 20 (Basic Astronomy and the Galaxy), Astrophysics 21 (Galaxies and Cosmology), and more. | Curriculum map for structuring a STEM reference pack by topic. |
| **Ay 1 — The Evolving Universe** (syllabus) | https://sites.astro.caltech.edu/ay1/Ay1_syllabus.html | S / M | Units, distances and parallaxes; celestial coordinates and time systems; telescopes and detectors; blackbody radiation, spectra, magnitudes and fluxes. | Parallax, celestial coordinates, and time systems map directly onto astrometry; blackbody/Wien material connects to the lore identity spectrum. |
| **Ph 136a: Applications of Classical Physics** (course page; text by Kip Thorne and Roger Blandford) | http://www.its.caltech.edu/~esp/ph136a/text.html | S / M | The page states Ph 136a/b/c is primarily based on *Applications of Classical Physics* by Kip Thorne and Roger Blandford, published 2017 by Princeton University Press, and that lecture notes are on Canvas for registered students. | Broad classical-physics foundations (gravitation, fluids, optics) behind orbital and astrophysical modeling. The book itself is commercial; cite, do not redistribute. |
| **NASA/IPAC Extragalactic Database (NED)** and **About NED** | https://ned.ipac.caltech.edu/ · https://ned.ipac.caltech.edu/Documents/Overview | S / T | Census of extragalactic objects with data joined across the literature; the home page notes a Sept 2026 release. | Example of cross-matched object identity across catalogs — relevant to reconciling system/body identifiers. |
| **NASA Exoplanet Archive** (hosted at IPAC, Caltech) | https://exoplanetarchive.ipac.caltech.edu/ | S | See N7. | See N7. |

### 2.2 University of Cambridge

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Lecture Notes — David Tong** (Professor of Theoretical Physics, University of Cambridge) | https://www.damtp.cam.ac.uk/user/tong/teaching.html | S / M | Open notes for courses mostly taught at Cambridge, including Dynamics and Relativity, Classical Dynamics, Vector Calculus, Fluid Mechanics, General Relativity, and Cosmology. | Classical dynamics and vector calculus underpin orbital integration; GR/cosmology support lore-grade scientific explanations. |
| **Lecture notes: Astrophysical fluid dynamics** — Gordon I. Ogilvie (arXiv:1604.03835, submitted 13 Apr 2016) | https://arxiv.org/abs/1604.03835 | S / M | Lecture notes and example problems from a course in Part III of the Mathematical Tripos at the University of Cambridge. | Mathematical-methods depth (PDEs, stability) for advanced astrophysics grounding in Nadir's corpus. |

### 2.3 Cornell University

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **arXiv.org e-Print archive** | https://arxiv.org/ | S / T / M | Open preprint archive; subject listing includes Astrophysics (astro-ph) subfields and Condensed Matter, among others. | Primary source for the Plan 34 ML papers and for astrophysics literature feeding Nadir. |
| **About arXiv** | https://info.arxiv.org/about/index.html | T | Curated research-sharing platform with more than three million articles in eight subject areas; notes arXiv is establishing itself as an independent nonprofit after its partnership with Cornell. | Provenance note: arXiv's Cornell era is historical. |
| **arXiv is now an independent nonprofit** (FAQ) | https://info.arxiv.org/about/spinout_faq.html | T | States that on July 1, 2026, arXiv established itself as an independent nonprofit; arXiv was founded in 1991. | Keeps citations accurate about arXiv's institutional home. |
| **Astronomy Course Archive** (Department of Astronomy) | https://astro.cornell.edu/course-archive | S / T | Lists department courses, e.g. ASTRO 1102 Our Solar System, ASTRO 2212 The Solar System: Planets, Small Bodies and New Worlds, ASTRO 3310 Planetary Image Processing, ASTRO 3334 Data Analysis and Research Techniques, ASTRO 3340/7340 Symbolic & Numerical Computing, ASTRO 4523 Modeling, Mining and Machine Learning in Astronomy. | Topic map linking planetary science with numerical computing and ML in astronomy — the same blend Nadir needs. |
| **Department of Astronomy and Cornell Center for Astrophysics and Planetary Science** | https://astro.cornell.edu/ | S | Department and CCAPS homepage. | Institutional entry point. |

### 2.4 Harvard University / Center for Astrophysics (CfA)

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Center for Astrophysics \| Harvard & Smithsonian** | https://www.cfa.harvard.edu/ | S | CfA home page (Harvard & Smithsonian). | Institutional home for ADS-derived literature infrastructure. |
| **CS50x 2026** — Harvard University's introduction to computer science (David J. Malan) | https://cs50.harvard.edu/x/ | T | Introduction to computer science and programming, emphasizing problem solving with and without code. | Technology foundation for tooling, data pipelines, and contributor onboarding. |
| **Free Mathematics Courses Online** (Harvard Professional & Lifelong Learning) | https://pll.harvard.edu/subject/mathematics/free | M | Listing of free Harvard online mathematics/data courses, e.g. probability and statistics offerings. | Probability/statistics grounding for uncertainty in estimates and eval scoring. |

### 2.5 Massachusetts Institute of Technology (MIT OpenCourseWare)

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **18.06 Linear Algebra** (Spring 2010) | https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/ | M | Matrix theory and linear algebra: systems of equations, vector spaces, determinants, eigenvalues. | Frame rotations, least-squares orbit fitting, and embedding/graph math for retrieval. |
| **18.03SC Differential Equations** (Fall 2011) | https://ocw.mit.edu/courses/18-03sc-differential-equations-fall-2011/ | M | Modeling natural laws as differential equations and solving them. | Equations of motion behind the `f64` propagator and numerical integration choices. |
| **16.346 Astrodynamics** (Fall 2008) | https://ocw.mit.edu/courses/16-346-astrodynamics-fall-2008/ | E / M | Fundamentals of astrodynamics, focusing on the two-body orbital initial-value problem (per course description). | Direct curriculum match for AI-Relic's orbital mechanics; reference for verification test cases. |
| **8.282J Introduction to Astronomy** (Spring 2006) | https://ocw.mit.edu/courses/8-282j-introduction-to-astronomy-spring-2006/ | S | Quantitative introduction to the physics of the solar system, stars, interstellar medium, galaxy, and universe. | Broad astronomy grounding for Nadir's scientific answers. |
| **6.006 Introduction to Algorithms** (Spring 2020) | https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-spring-2020/ | T / M | Algorithms, algorithmic paradigms, and data structures; mathematical modeling of computational problems. | Routing, scheduling, and graph algorithms for hauling and carrier logistics. |
| **ESD.33 Systems Engineering** (Summer 2010) | https://ocw.mit.edu/courses/engineering-systems-division/esd-33-systems-engineering-summer-2010/ | E | Interdisciplinary approach: customer needs and required functionality early, requirements documentation, design synthesis, system validation. | Complements the NASA SE Handbook (N1) for planning shell/Nadir interfaces and validation. |

### 2.6 University of Oxford

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Short Option S26 — Stars and Galaxies** (Dr. Andrew Bunker, Department of Physics) | https://users.physics.ox.ac.uk/~Bunker/s26StarsGalaxies.htm | S | Syllabus: measurement of physical properties of stars and galaxies; parallax and the distance ladder; magnitude systems and luminosity/effective temperature. | Parallax and distance-ladder material supports astrometric distance reasoning and lore accuracy. |
| **85 student lectures free to air** (Mathematical Institute) | https://www.maths.ox.ac.uk/node/66467 | M | 85 freely available lectures across all four undergraduate years, including geometry, calculus, number theory, topology, and probability. | Mathematical foundations library for geometry and probability. |
| **Explore Engineering Online** (Department of Engineering Science, outreach) | https://eng.ox.ac.uk/what-is-engineering/explore-engineering-online | E | Curated list of free online engineering resources. | Outreach-level engineering entry point; lower depth than N1/ESD.33. |

### 2.7 Princeton University

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Research — Department of Astrophysical Sciences** | https://web.astro.princeton.edu/research | S | Research across astronomy and astrophysics: theoretical, observational, computational, large-scale survey, and instrumentation approaches. | Survey of astrophysics research modes for corpus planning. |
| **ORF 363 / COS 323, F25 — Computing and Optimization** (Amir Ali Ahmadi, Fall 2025) | https://aaa.princeton.edu/orf363 | M / T | Undergraduate course on computing and optimization, with syllabus and lecture materials linked. | Optimization and numerical computing foundations for logistics planning. |
| **Galactic Dynamics: Second Edition** — James Binney and Scott Tremaine (Princeton University Press, 2008) | https://press.princeton.edu/books/paperback/9780691130279/galactic-dynamics | S / M | Publisher page for the second edition (920 pages). Commercial book; cite only. | Galactic-scale dynamics reference for lore and large-scale structure explanations. |

### 2.8 Stanford University

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Convex Optimization — Boyd and Vandenberghe** | https://web.stanford.edu/~boyd/cvxbook/ | M | Book page for *Convex Optimization* by Stephen Boyd and Lieven Vandenberghe (Cambridge University Press), with course material links. | Convex formulations for allocation and scheduling problems in hauling/colony logistics. |
| **EE364A — Convex Optimization I** (Stanford Engineering Everywhere) | https://see.stanford.edu/Course/EE364A | M / E | Recognizing and solving convex optimization problems in engineering; convex sets and functions; least-squares, linear and quadratic programs. | Least-squares and LP/QP methods for fitting and resource allocation. |
| **AA 279A — Space Mechanics** (Stanford Bulletin) | https://bulletin.stanford.edu/courses/aa-279a | E / M | Orbits of near-earth satellites and interplanetary probes; relative motion; transfer and rendezvous; orbit determination; oblateness; decay of satellite orbits. | Orbit determination and transfer concepts relevant to route planning and propagator validation. |
| **Space Mechanics Course** (Stanford Online, AA279A) | https://online.stanford.edu/courses/aa279a-space-mechanics | E | Online version listing; page states it is not open for enrollment at this time. | Same topic as above; availability caveat noted. |
| **CS229: Machine Learning** | https://cs229.stanford.edu/ · archived SEE version: https://see.stanford.edu/Course/CS229 | T | Broad introduction to machine learning and statistical pattern recognition: supervised/unsupervised learning, learning theory, reinforcement learning. | ML foundations behind Nadir's training and eval work (Plans 33/34). |
| **CS231n Deep Learning for Computer Vision** (course notes) | https://cs231n.github.io/ | T | Notes accompanying Stanford CS231n; Spring 2026 assignments listed. | Vision foundations if Nadir's vision pipeline expands. |

### 2.9 University of California, Berkeley

| Verified title | URL | Pillar | Scope | Application to AI-Relic / Nadir |
|---|---|---|---|---|
| **Labs — Astronomy** | https://astro.berkeley.edu/research/labs | S / T | Lists Breakthrough Listen, the Cryo Lab overseen by the Radio Astronomy Lab group, and others. | Instrumentation and signal-processing context for radio astronomy. |
| **Research Centers — Astronomy** | https://astro.berkeley.edu/research/research-centers | S | Lists the Theoretical Astrophysics Center, Multi-RAPTOR Research Center, and Radio Astronomy Laboratory. | Institutional map of Berkeley astronomy research. |
| **CS 188 Introduction to Artificial Intelligence** | https://inst.eecs.berkeley.edu/~cs188/su26/ | T | UC Berkeley introductory artificial intelligence course page (Summer 2026 schedule). | Planning and search foundations for co-pilot decision support. |
| **Math 54 — Linear Algebra & Differential Equations** | https://math.berkeley.edu/courses/overview/lowerdivcourses/math54 | M | Linear algebra (vector spaces, eigenvalues), linear ODEs and systems, Fourier series. | Compact combined reference for the linear algebra + ODE core of orbital math. |

**Universities covered:** 9 — Caltech, Cambridge, Cornell, Harvard/CfA, MIT, Oxford, Princeton, Stanford, UC Berkeley.

---

## 3. Cross-Cutting STEM Synthesis for AI-Relic & Nadir

### (a) Deterministic Rust `f64` orbital / astrometry engine
- **Reference truth:** JPL Horizons (N2) for independent ephemerides; JPL Planetary Physical Parameters (N9) and NSSDC Planetary Fact Sheets (N10) for constants.
- **Frames & time:** Basics of Spaceflight Ch. 2 Reference Systems (N12), SPICE Time Subsystem (N5), and SPICE documentation (N3, N4) for frame/kernel separation and UTC/TDB/TT handling.
- **Dynamics curriculum:** MIT 16.346 Astrodynamics, Stanford AA 279A Space Mechanics, MIT 18.03SC and Berkeley Math 54 for ODEs, MIT 18.06 for linear algebra, Basics of Spaceflight Ch. 3 (N13).
- **Independent check tool:** NASA GMAT (N14).
- **Astrometry concepts:** Caltech Ay 1 (parallax, celestial coordinates, time systems) and Oxford S26 (parallax and the distance ladder).

### (b) Hauling / colony linear & convex optimization
- Stanford *Convex Optimization* and EE364A (least-squares, LP, QP), Princeton ORF 363 / COS 323 (computing and optimization), MIT 6.006 (graph/scheduling algorithms), MIT 18.06 (matrix formulations).
- Suggested use: express depot deficits, carrier staging, and trip allocation as LP/assignment problems solved deterministically in the shell; Nadir explains the result rather than computing it.

### (c) Human-factors cockpit / systems engineering
- NASA Systems Engineering Handbook (N1) and MIT ESD.33 for requirements, interfaces, and verification.
- NASA Human Systems Integration Handbook (N15) and Human Integration Design Handbook (N16) for operator-centered design: attention budget, alert priority, and the Zero-AI Mode opt-out for squadron members who want no AI presence.
- Oxford Engineering Science outreach list (lower depth) as a general engineering pointer.

### (d) Nadir's verified scientific grounding corpus (`relic-lore-v1.sqlite` / future STEM reference pack)
- **Literature discovery:** NASA ADS / SciX (N6), arXiv (Cornell-founded, independent nonprofit since 2026-07-01), NTRS (N8).
- **Catalogs:** NASA Exoplanet Archive (N7), NED (Caltech/IPAC).
- **Teaching corpora:** MIT 8.282J, Cambridge Tong notes and Ogilvie Part III notes, Cornell Astronomy Course Archive topics, Harvard/CfA, Princeton Astrophysical Sciences, Berkeley astronomy labs.
- **Technology/ML foundations:** Harvard CS50x, Stanford CS229 and CS231n, Berkeley CS188.
- Suggested pack rule: ingest only openly licensed pages or metadata plus short factual summaries with source URLs; do not redistribute commercial books (Thorne & Blandford; Binney & Tremaine).

---

## 4. Verification Notes & Caveats

- `ui.adsabs.harvard.edu` now presents **SciX (Science Explorer)**, built on NASA ADS; cited as such.
- The Caltech `pmaweb.caltech.edu` Ph 136 draft-notes host did not respond; the verified `its.caltech.edu` Ph 136a page was used instead, and it cautions that old online drafts differ from the published book.
- `astro.cornell.edu` refused the fetch tool (HTTP 403) but was read successfully by direct download; course titles are taken from that page.
- Harvard Astronomy course-description pages returned HTTP 403 to both methods and were excluded.
- A Princeton-hosted PDF titled "Theoretical Astrophysics" was authored at the University of Zurich and was excluded from the Princeton list.
- Stanford Online AA279A is listed but not currently open for enrollment.
