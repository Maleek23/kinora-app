# CHROMA by UN/TITLD (historical notes)

> **Read this first (8 November 2026).** This file is the old Replit agent's notes from October 2025, when the product was CHROMA. Kinora no longer depends on Replit. Current sources of truth: `README.md` (architecture and environment), `shared/tiers.ts` (plans: Free, Plus, Pro), `docs/DEPLOY.md` (hosting), and `docs/ops/` (operations). Corrections to the notes below:
> - The Tool page, `UploadZone`, `PreviewGallery` and the other `components/lut/*` components were removed (commit `495bc31`).
> - `/support` is now the help centre at `/help`, with one configurable contact address (`SUPPORT_EMAIL`, placeholder `support@kinorafilm.com`). The untitld.co addresses are retired.
> - Plans are Free, Plus and Pro. Stored `creator` and `studio` tiers map to Plus and Pro.
> - The database can be any Postgres (Render, Neon, Docker), not only Neon.

## Overview
CHROMA is a professional toolkit for cinematographers and colorists, offering comprehensive LUT (Look-Up Table) conversion, generation, and analysis. It provides industry-standard support for all major LUT formats with a freemium pricing model. The project aims to provide an essential tool for creators and professionals in the color grading industry, featuring an Image-to-LUT generator that authentically extracts color science from reference images, and robust tools for LUT conversion and analysis.

## Recent Changes
- **2025-10-26**: Improved Six-Stage Architecture readability and consistency - increased text contrast (text-foreground/70-90 vs text-muted-foreground), set consistent visualization container height (h-[360px]), centered and wrapped all visualizations with max-widths for uniform sizing, updated minimap text colors for better readability, maintaining cinema-grade minimalism with improved accessibility.
- **2025-10-24**: Ultra-subtle cinema-grade refinement with marketing-focused pricing redesign - reduced hero glow by 70% (opacity 0.045/0.036/0.024 with mix-blend-mode screen, 8s breathing animation), enhanced grid fade zones (0-15% top, 85-100% bottom) for seamless header/footer flow, reduced grid opacity to 0.03 for whisper-subtle blueprint aesthetic, added smooth gradient overlays between all content sections eliminating harsh boundaries, removed all card borders and section dividers across Landing and SixStageArchitecture for seamless flow, removed header/footer borders (replaced with zero-gap seamless stacking), replaced hard divider lines with ultra-subtle gradient fades, upgraded Stage 1 visualization to true 3D cylindrical L*a*b* representation with perspective transform, showing cylindrical color space with L* vertical axis, a*b* chromatic planes (top/middle/bottom ellipses), grid pattern surface texture, and proper depth cueing, enlarged all stage visualizations to use full available space (min-height 320px), completely redesigned pricing cards with dramatic staircase heights (360px→440px→520px→600px) using flex layout (items-end), distinct tier-specific background gradients (Free plain, Creator coral/20%, Pro primary/25% with shadow, Studio purple/25%), Pro card emphasized as conversion target (wider, stronger color, shadow-xl), badges positioned on card edge (-top-3) with increased size (text-xs px-3 py-1), massively tightened all spacing throughout landing page (gradient blends reduced by 50-60%, section padding py-16→py-10, card gaps reduced, feature card padding p-8→p-6), reduced footer spacing to h-12, fixed all pages to show grid (removed bg-background from CreateFromImages, LutFormats, InstallLuts, About), achieving barely-perceptible atmospheric aesthetic with strong pricing visual hierarchy and compact, efficient scrolling experience.
- **2025-10-24**: Comprehensive cinema-grade visual refinement - reduced hero glow to subtle multi-layer system (opacity 0.15/0.12/0.08 with mix-blend-mode screen, 8s breathing animation), updated grid to fixed overlay with gradient masks for seamless top/bottom fade (0-10%, 90-100%), reduced header/footer to glassmorphism effect (bg/20 with 20px blur) with embedded grid overlays (0.08 opacity matching main grid), achieving atmospheric professional aesthetic that flows organically across entire page. Removed "by UN/TITLD" from header, moved UN/TITLD animation to footer copyright only.
- **2025-10-24**: Completed comprehensive color consistency audit across entire application - systematically replaced ALL hardcoded color values (purple-500, cyan-500, blue-500, pink-500, hex colors in SVGs) with semantic tokens (primary, chart-2, chart-3) in 9 files: AuthPage, Upgrade, Convert, InstallLuts, LutFormats, SixStageArchitecture, UpgradePrompt, ColorCube3D, PreviewGallery. Warm coral pink aesthetic now consistently applied throughout app.
- **2025-10-24**: Added subtle technical grid pattern (24px) to main background extending across entire app including header/footer for professional blueprint aesthetic. Added centered ambient coral pink/blue-purple/red glow to hero section.
- **2025-10-24**: Updated color palette to cinematic warmth spectrum - coral salmon pink accent (12°), matching logo's brightest colors. Blue-purple primary (240°) → coral pink (12°) → red (0°) gradient for warm, inviting aesthetic.
- **2025-10-24**: Enlarged logo to h-32/h-40, centered layout with "By UN/TITLD" below, reduced headline size for better visual hierarchy. UN/TITLD animation speed increased to 300ms for snappier interaction.
- **2025-10-24**: Fixed 5 production-critical LUT generator bugs: NaN propagation in gamma correction, division by zero in tonemap/clustering/image preprocessing, floating-point precision in gamut mapping, silent failures on corrupted images.
- **2025-10-22**: Substantially improved Settings, Generate, and Tools pages with director-level UI/UX enhancements - refined layouts, better spacing, improved visual hierarchy, cleaner cards, professional aesthetics using CHROMA gradient colors throughout.
- **2025-10-22**: Director-level UI/UX enhancements to header and footer - reduced header height (h-14), refined active states with gradient bottom borders, compact footer with single-row layout, improved tier badge design, tighter spacing throughout.
- **2025-10-22**: Fixed Landing and How It Works pages to use CHROMA gradient palette consistently - replaced all literal color gradients with semantic tokens (primary, chart-2, chart-3).
- **2025-10-22**: Completed systematic page consistency audit - fixed all pages to use correct gradient colors and removed all nested CinemaBackground wrappers for optimal performance.
- **2025-10-22**: Simplified Dashboard layout - removed Color Scopes histogram section and Live Preview workspace. Dashboard now features only Quick Actions (4 cards), Recent Activity, and Usage Stats.
- **2025-10-22** (UploadZone since removed): Reduced UploadZone height from 500px to 280px with smaller icons (48px) and more compact typography for professional, space-efficient design.

## User Preferences
Preferred communication style: Simple, everyday language.
Color Scheme: Cinematic warmth spectrum - blue-purple primary (240° brand identity), coral salmon pink chart-2 (12° matching logo), red chart-3 (0°). Warm, inviting, high-contrast gradient. ALL pages use semantic tokens consistently.
Design: Cinema-grade professional aesthetic with translucent cards, minimal layout, no childish or overly decorative elements

## System Architecture

### Frontend
- **Framework**: React 18+ with TypeScript and Vite.
- **Routing**: Wouter for client-side routing.
- **State Management**: Local React state, custom auth context, React Query for server state.
- **UI Components**: Radix UI primitives and shadcn/ui for accessible components.
- **Typography**: Inter font family exclusively for clean, professional aesthetic.
- **Styling**: Professional minimalism - static backgrounds with simple gradients, translucent cards with backdrop blur, smooth hover effects, and gradient icon accents. No decorative animations.
- **Card Pattern**: Consistent across all pages - `bg-background/80 backdrop-blur-sm hover-elevate transition-all duration-300` for sleek, interactive depth.
- **Icon Containers**: Gradient backgrounds (w-10/w-12 h-10/h-12 rounded-xl bg-gradient-to-br from-{color}/20 to-{color}/20) for visual hierarchy on key features.
- **Visual Components**: Only science-based visualizations that demonstrate actual color processing (ColorCube3D for 3D L*a*b* color space, tone curve graphs, color cluster displays, gamut visualization, histogram charts, before/after LUT comparisons, quality gauges).
- **CinemaBackground**: Centralized static background component with simple gradient (no animations or orbs), providing consistent minimal theming across all pages. Single instance in App.tsx ensures optimal performance.
- **Design Patterns**: Component composition, controlled components, custom hooks, tabbed navigation, debounced real-time preview updates.
- **SEO**: Comprehensive meta tags (Open Graph, Twitter Cards) and keyword optimization.

### Backend
- **Runtime**: Node.js with Express.js.
- **API Design**: RESTful endpoints under `/api` for authentication and LUT processing.
- **LUT Processing**:
    - **Parser**: Supports .cube (3D), .3dl (3D), and .lut (1D) with auto-detection, validation, metadata.
    - **Generator**: Professional color science pipeline (ACEScg conversion, denoising, K-means clustering, dense histograms, skin tone detection, Lab/LCh operations, filmic tone curves, gamut mapping). Exports to .cube, .3dl, .lut, .look, .xmp.
    - **Converter**: Converts between supported formats with grid resampling (17x17x17, 33x33x33, 65x65x65) using trilinear interpolation.
    - **Analyzer**: Detects invalid points, identifies banding, reports quality metrics, and provides quality scoring.
    - **Optimizer**: Clamps RGB values to [0,1], handles invalid values, supports format conversion.
- **File Handling**: Multer for `multipart/form-data` with in-memory storage.

### Data Storage
- **Database**: PostgreSQL via Drizzle ORM (Neon's HTTP driver for Neon URLs, node-postgres for any other Postgres).
- **Schema**: Users (id, email, password, tier, profile details, usage), presets (id, name, userId, folder, format, lutData), password_reset_tokens.
- **Session Management**: Express session with `connect-pg-simple` and Passport.js.

### System Design Choices
- **UI/UX**: Strict minimalism - clean, professional interface focused on functionality and color science tools only.
- **Navigation Architecture**: Hub-and-spoke model with Image-to-LUT generation as the main entry point.
- **Pricing Strategy**: Free, Plus and Pro (see `shared/tiers.ts`), integrated with Stripe. Creator and Studio are retired names.
- **Technical Implementations**: Professional color science pipeline verified against VES/CIE standards (ACEScg/Lab/LCh transforms, k-means clustering, filmic tone curves, gamut mapping, skin tone protection, blue-fastest indexing, trilinear interpolation, server-side validation, real-time preview).
- **Feature Specifications**:
    - **Image to LUT**: Cinema-grade color extraction, tier-dependent grid size and output format.
    - **LUT Conversion**: Tier-dependent format support and grid resampling.
    - **LUT Analysis**: Quality scoring, banding/invalid point detection, RGB statistics.
    - **LUT Optimization**: Clamps RGB values.
    - **Authentication**: Email/password with crypto.scrypt hashing, session management, tier-based feature access, password reset.
    - **User Profiles**: Professional details (occupation, company, experience), bio, social links (website, Twitter, Instagram, LinkedIn), editable in Account Settings.
    - **Preset Management**: Saving and organization with tier-dependent limits and metadata.
    - **Usage Tracking**: Monthly conversions tracked for Free tier.
    - **Email Delivery**: Automatic email delivery of generated LUT files and password reset emails via Resend.
    - **Help centre**: `/help` (formerly `/support`), FAQ with search and the `SUPPORT_EMAIL` contact address.

## External Dependencies

- **Image Processing**: Sharp.
- **File Processing**: Multer.
- **UI Libraries**: Radix UI, shadcn/ui, Embla Carousel, cmdk, Lucide React.
- **Database & ORM**: @neondatabase/serverless, Drizzle ORM, drizzle-zod.
- **Validation & Forms**: Zod, React Hook Form, @hookform/resolvers.
- **Styling & Utilities**: Tailwind CSS, PostCSS, Autoprefixer, class-variance-authority, clsx, tailwind-merge.
- **Date Handling**: date-fns.
- **Authentication**: Passport.js, bcrypt, express-session, connect-pg-simple.
- **Payments**: Stripe.
- **Email Service**: Resend.