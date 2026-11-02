import { useState, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Stage {
  number: number;
  name: string;
  technical: string;
  description: string;
  visualization: React.ReactNode;
  details: string[];
}

const stages: Stage[] = [
  {
    number: 1,
    name: "CIE L*a*b* Transform",
    technical: "Perceptually Uniform Color Space",
    description: "Transforms RGB colors into the CIE L*a*b* color space, ensuring perceptually uniform color processing.",
    visualization: (
      <svg viewBox="0 0 300 300" className="w-full mx-auto" style={{ transform: 'perspective(800px) rotateX(10deg)' }}>
        <defs>
          {/* 3D gradient for main cylinder body */}
          <linearGradient id="lab3DCylinder" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.25" />
            <stop offset="50%" stopColor="hsl(var(--chart-2))" stopOpacity="0.2" />
            <stop offset="100%" stopColor="hsl(var(--chart-3))" stopOpacity="0.15" />
          </linearGradient>
          {/* Top ellipse gradient */}
          <radialGradient id="labTopGrad" cx="50%" cy="50%">
            <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity="0.35" />
            <stop offset="100%" stopColor="hsl(var(--chart-2))" stopOpacity="0.15" />
          </radialGradient>
          {/* Bottom shadow */}
          <radialGradient id="labBottomShadow" cx="50%" cy="50%">
            <stop offset="0%" stopColor="hsl(var(--muted))" stopOpacity="0.2" />
            <stop offset="100%" stopColor="hsl(var(--muted))" stopOpacity="0" />
          </radialGradient>
          {/* Grid pattern for cylindrical surface */}
          <pattern id="labGrid" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="20" stroke="hsl(var(--primary))" strokeWidth="0.3" opacity="0.2"/>
            <line x1="0" y1="0" x2="20" y2="0" stroke="hsl(var(--chart-2))" strokeWidth="0.3" opacity="0.2"/>
          </pattern>
        </defs>
        
        {/* Ground shadow */}
        <ellipse cx="150" cy="260" rx="85" ry="25" fill="url(#labBottomShadow)" />
        
        {/* 3D Cylindrical body (L* axis) */}
        <path 
          d="M 65 80 L 65 240 Q 150 260, 235 240 L 235 80 Q 150 60, 65 80 Z" 
          fill="url(#lab3DCylinder)" 
          stroke="hsl(var(--primary))" 
          strokeWidth="1" 
          opacity="0.8"
        />
        
        {/* Grid pattern on cylinder surface */}
        <path 
          d="M 65 80 L 65 240 Q 150 260, 235 240 L 235 80 Q 150 60, 65 80 Z" 
          fill="url(#labGrid)" 
          opacity="0.3"
        />
        
        {/* Top ellipse (a*b* plane at high L*) */}
        <ellipse cx="150" cy="80" rx="85" ry="25" fill="url(#labTopGrad)" stroke="hsl(var(--primary))" strokeWidth="1.5" opacity="0.6"/>
        
        {/* Bottom ellipse (a*b* plane at low L*) */}
        <ellipse cx="150" cy="240" rx="85" ry="30" fill="hsl(var(--muted))" fillOpacity="0.15" stroke="hsl(var(--chart-3))" strokeWidth="1" opacity="0.4"/>
        
        {/* Cross-section circle showing a*b* chromatic plane */}
        <ellipse cx="150" cy="160" rx="75" ry="22" fill="none" stroke="hsl(var(--chart-2))" strokeWidth="1.5" strokeDasharray="3,3" opacity="0.5"/>
        
        {/* L* axis (vertical through center) */}
        <line x1="150" y1="50" x2="150" y2="265" stroke="hsl(var(--foreground))" strokeWidth="2" opacity="0.7" />
        <polygon points="150,48 146,56 154,56" fill="hsl(var(--foreground))" opacity="0.7"/>
        <text x="165" y="45" fill="hsl(var(--foreground))" fontSize="14" fontWeight="600" opacity="0.85">L*</text>
        <text x="155" y="280" fill="hsl(var(--muted-foreground))" fontSize="11" fontWeight="500" opacity="0.7">(Lightness)</text>
        
        {/* a* axis (red-green, horizontal) */}
        <line x1="70" y1="160" x2="230" y2="160" stroke="hsl(var(--chart-2))" strokeWidth="1.8" opacity="0.6" />
        <polygon points="232,160 224,157 224,163" fill="hsl(var(--chart-2))" opacity="0.6"/>
        <text x="235" y="165" fill="hsl(var(--chart-2))" fontSize="13" fontWeight="600" opacity="0.8">a*</text>
        <text x="235" y="177" fill="hsl(var(--muted-foreground))" fontSize="9" fontWeight="500" opacity="0.65">(red↔green)</text>
        
        {/* b* axis (yellow-blue, depth perspective) */}
        <line x1="150" y1="138" x2="150" y2="182" stroke="hsl(var(--chart-3))" strokeWidth="1.8" opacity="0.5" />
        <ellipse cx="150" cy="138" rx="3" ry="2" fill="hsl(var(--chart-3))" opacity="0.5"/>
        <polygon points="150,184 147,178 153,178" fill="hsl(var(--chart-3))" opacity="0.5"/>
        <text x="155" y="135" fill="hsl(var(--chart-3))" fontSize="13" fontWeight="600" opacity="0.8">b*</text>
        <text x="155" y="145" fill="hsl(var(--muted-foreground))" fontSize="9" fontWeight="500" opacity="0.65">(yellow↔blue)</text>
        
        {/* Dimension labels */}
        <text x="10" y="80" fill="hsl(var(--muted-foreground))" fontSize="10" opacity="0.6">100</text>
        <text x="10" y="160" fill="hsl(var(--muted-foreground))" fontSize="10" opacity="0.6">50</text>
        <text x="10" y="240" fill="hsl(var(--muted-foreground))" fontSize="10" opacity="0.6">0</text>
      </svg>
    ),
    details: [
      "Converts from device-dependent RGB to perceptual L*a*b*",
      "Lightness (L*) separated from color (a*, b*)",
      "Enables accurate skin tone detection and protection",
      "Foundation for professional color grading"
    ]
  },
  {
    number: 2,
    name: "K-means Clustering",
    technical: "Dominant Color Extraction",
    description: "Runs k-means over the image to extract its dominant colour clusters - the essential palette.",
    visualization: (
      <div className="space-y-4 w-full max-w-[280px] mx-auto flex flex-col justify-center h-full">
        <div className="grid grid-cols-4 gap-3">
          {['hsl(var(--primary))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--primary) / 0.6)', 'hsl(var(--chart-2) / 0.7)', 'hsl(var(--chart-3) / 0.8)', 'hsl(var(--muted-foreground))', 'hsl(var(--foreground))'].map((color, i) => (
            <div
              key={i}
              className="w-full aspect-square rounded-lg shadow-lg"
              style={{ backgroundColor: color }}
            />
          ))}
        </div>
        <p className="text-xs text-center text-foreground/70 font-mono">Extracted Color Palette</p>
      </div>
    ),
    details: [
      "Extracts the dominant colour clusters (k-means, 12 centres)",
      "Preserves color relationships and intensity",
      "Handles complex gradients smoothly",
      "Optimized for cinematic color palettes"
    ]
  },
  {
    number: 3,
    name: "Filmic Tone Curves",
    technical: "Cinema S-Curve Application",
    description: "Applies professional film-style tone curves for natural highlight rolloff and shadow detail preservation.",
    visualization: (
      <div className="w-full max-w-[240px] mx-auto flex items-center justify-center h-full">
        <svg viewBox="0 0 200 200" className="w-full">
        <defs>
          <linearGradient id="curveGradient" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="hsl(var(--primary))" />
            <stop offset="100%" stopColor="hsl(var(--chart-2))" />
          </linearGradient>
        </defs>
        {/* Grid */}
        <g stroke="hsl(var(--border))" strokeWidth="1" opacity="0.3">
          {[0, 50, 100, 150, 200].map(v => (
            <>
              <line key={`h-${v}`} x1="20" y1={v * 0.9 + 10} x2="190" y2={v * 0.9 + 10} />
              <line key={`v-${v}`} x1={v * 0.85 + 20} y1="10" x2={v * 0.85 + 20} y2="190" />
            </>
          ))}
        </g>
        {/* Linear curve (reference) */}
        <line x1="20" y1="190" x2="190" y2="10" stroke="hsl(var(--muted-foreground))" strokeWidth="2" strokeDasharray="4" opacity="0.5" />
        {/* S-Curve (filmic) */}
        <path
          d="M 20 190 Q 60 170, 80 130 T 140 50 T 190 10"
          fill="none"
          stroke="url(#curveGradient)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <text x="100" y="205" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="10" opacity="0.7">
          Input →
        </text>
        <text x="5" y="100" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="10" opacity="0.7" transform="rotate(-90 5 100)">
          Output →
        </text>
      </svg>
      </div>
    ),
    details: [
      "Smooth highlight rolloff (prevents clipping)",
      "Rich shadow detail retention",
      "Applies a Hable filmic tone curve",
      "Professional cinema-grade tonality"
    ]
  },
  {
    number: 4,
    name: "Skin Tone Protection",
    technical: "Selective Color Preservation",
    description: "Detects and protects skin tone ranges to prevent unnatural color shifts in portraits and people.",
    visualization: (
      <div className="relative w-full max-w-[240px] mx-auto flex items-center justify-center h-full">
        <svg viewBox="0 0 200 200" className="w-full">
          {/* Color wheel */}
          <defs>
            <radialGradient id="skinGradient">
              <stop offset="0%" stopColor="#f5d5c0" />
              <stop offset="100%" stopColor="#8d5524" />
            </radialGradient>
          </defs>
          <circle cx="100" cy="100" r="80" fill="none" stroke="hsl(var(--border))" strokeWidth="1" opacity="0.3" />
          {/* Skin tone protected arc */}
          <path
            d="M 140 40 A 80 80 0 0 1 160 100"
            fill="none"
            stroke="url(#skinGradient)"
            strokeWidth="20"
            strokeLinecap="round"
          />
          <circle cx="100" cy="100" r="3" fill="hsl(var(--primary))" />
          <text x="100" y="100" dy="20" textAnchor="middle" fill="hsl(var(--foreground))" fontSize="10" opacity="0.7">
            Protected Zone
          </text>
        </svg>
      </div>
    ),
    details: [
      "Identifies skin tone vector in L*a*b* space",
      "Protects hues from 15°-50° (skin tone line)",
      "Works across all skin tones and ethnicities",
      "Prevents unnatural green/magenta casts"
    ]
  },
  {
    number: 5,
    name: "Gamut Compression",
    technical: "Color Space Mapping",
    description: "Pulls out-of-gamut colors back into Rec.709 by reducing chroma while holding hue.",
    visualization: (
      <div className="w-full max-w-[280px] mx-auto flex items-center justify-center h-full">
        <div className="flex gap-3 justify-center items-end">
          <div className="text-center">
            <div className="w-16 h-16 rounded-lg bg-primary/20 shadow-lg" />
            <p className="text-[10px] mt-2 text-foreground/70 font-medium">Rec.709</p>
          </div>
          <div className="text-center">
            <div className="w-20 h-20 rounded-lg bg-primary/25 shadow-lg" />
            <p className="text-[10px] mt-2 text-foreground/70 font-medium">P3</p>
          </div>
          <div className="text-center">
            <div className="w-24 h-24 rounded-lg bg-primary/30 shadow-lg" />
            <p className="text-[10px] mt-2 text-foreground/70 font-medium">Rec.2020</p>
          </div>
        </div>
      </div>
    ),
    details: [
      "Compresses into the Rec.709 gamut",
      "Hue-preserving compression algorithm",
      "Prevents color clipping artifacts",
      "Broadcast and cinema-safe output"
    ]
  },
  {
    number: 6,
    name: "White Balance",
    technical: "White Balance Correction",
    description: "Neutralizes the lighting cast, so the extracted look does not carry the reference frame white point.",
    visualization: (
      <div className="w-full max-w-[280px] mx-auto flex items-center justify-center h-full">
        <div className="grid grid-cols-3 gap-3">
          {[
            { temp: '3200K', color: 'from-orange-400 to-orange-600', label: 'Warm' },
            { temp: '5500K', color: 'from-gray-200 to-gray-400', label: 'Neutral' },
            { temp: '7500K', color: 'from-blue-300 to-blue-500', label: 'Cool' }
          ].map(({ temp, color, label }) => (
            <div key={temp} className="text-center">
              <div className={`w-full aspect-square rounded-lg bg-gradient-to-br ${color} shadow-lg`} />
              <p className="text-[9px] mt-2 text-foreground/70 font-mono">{temp}</p>
              <p className="text-[8px] text-foreground/60">{label}</p>
            </div>
          ))}
        </div>
      </div>
    ),
    details: [
      "Detects image white point (color temperature)",
      "Estimates the scene white point by gray-world averaging",
      "Neutralizes lighting color cast",
      "Ensures consistent color reproduction"
    ]
  }
];

export function SixStageArchitecture() {
  const [currentStage, setCurrentStage] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const goToStage = (index: number) => {
    const newIndex = Math.max(0, Math.min(stages.length - 1, index));
    setCurrentStage(newIndex);
  };

  const stage = stages[currentStage];

  return (
    <section className="py-20 relative z-10" data-section="six-stage">
      <div className="container mx-auto px-4 max-w-5xl rounded-2xl border border-border/20 bg-background/10 p-8 md:p-12">
        {/* Header */}
        <div className="mb-12 max-w-3xl">
          <h2 className="text-3xl md:text-4xl font-bold mb-4">
            Six-Stage Color Science Architecture
          </h2>
          <p className="text-base text-foreground/70">
            The pipeline behind every LUT, stage by stage. Each stage below maps to code in this repository.
          </p>
        </div>

        {/* Progress Dots */}
        <div className="flex justify-center gap-2 mb-8">
          {stages.map((_, index) => (
            <button
              key={index}
              onClick={() => goToStage(index)}
              className="group flex h-6 items-center"
              data-testid={`button-stage-dot-${index + 1}`}
              aria-label={`Go to stage ${index + 1}`}
            >
              {/* Was a bare 4x4px button: it fails the target-size audit and is genuinely
                  hard to hit on a phone. Hit area is now 24px tall; the bar stays 4px. */}
              <span
                className={`block h-1 rounded-full transition-all ${
                  index === currentStage
                    ? 'w-10 bg-foreground'
                    : 'w-4 bg-border group-hover:bg-muted-foreground/40'
                }`}
              />
            </button>
          ))}
        </div>

        {/* Main Stage Display */}
        <div ref={containerRef} className="mb-8">
          <div className="grid md:grid-cols-2 gap-8 md:gap-12" data-testid={`card-stage-${currentStage + 1}`}>
            {/* Left: Content */}
            <div className="space-y-6">
              {/* Stage Number & Title */}
              <div className="space-y-2">
                <div className="text-sm font-mono text-foreground/60" data-testid={`text-stage-${stage.number}-number`}>
                  Stage {stage.number}
                </div>
                <h3 className="text-2xl font-bold text-foreground" data-testid={`text-stage-${stage.number}-name`}>
                  {stage.name}
                </h3>
                <p className="text-sm text-foreground/70" data-testid={`text-stage-${stage.number}-technical`}>
                  {stage.technical}
                </p>
              </div>

              {/* Description */}
              <p className="text-sm leading-relaxed text-foreground/80" data-testid={`text-stage-${stage.number}-description`}>
                {stage.description}
              </p>

              {/* Technical Details */}
              <div data-testid={`section-stage-${stage.number}-details`}>
                <p className="text-xs font-semibold mb-3 text-foreground/90">Technical Implementation</p>
                <ul className="space-y-2">
                  {stage.details.map((detail, i) => (
                    <li key={i} className="text-xs text-foreground/75 flex items-start gap-2 leading-relaxed" data-testid={`text-stage-${stage.number}-detail-${i + 1}`}>
                      <span className="text-foreground/50 mt-0.5">•</span>
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Right: Visualization */}
            <div className="flex flex-col items-center justify-center" data-testid={`section-stage-${stage.number}-visualization`}>
              <div className="w-full flex items-center justify-center h-[360px] rounded-xl border border-border/30 bg-background/20 p-6">
                {stage.visualization}
              </div>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <div className="flex justify-between items-center">
          <Button
            variant="ghost"
            onClick={() => goToStage(currentStage - 1)}
            disabled={currentStage === 0}
            data-testid="button-prev-stage"
            className="text-sm"
          >
            <ChevronLeft className="w-4 h-4 mr-1" />
            Previous
          </Button>
          
          <div className="text-xs font-mono text-foreground/60">
            {currentStage + 1} / {stages.length}
          </div>

          <Button
            variant="ghost"
            onClick={() => goToStage(currentStage + 1)}
            disabled={currentStage === stages.length - 1}
            data-testid="button-next-stage"
            className="text-sm"
          >
            Next
            <ChevronRight className="w-4 h-4 ml-1" />
          </Button>
        </div>

        {/* Minimap */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {stages.map((s, index) => (
            <button
              key={index}
              onClick={() => goToStage(index)}
              className={`p-3 rounded-lg border-0 transition-all text-left hover-elevate ${
                index === currentStage
                  ? 'bg-primary/10'
                  : 'bg-background'
              }`}
              data-testid={`button-minimap-stage-${index + 1}`}
            >
              <div className={`text-2xl font-bold mb-1 ${
                index === currentStage ? 'text-primary' : 'text-primary/30'
              }`}>
                {s.number}
              </div>
              <div className={`text-[10px] font-semibold line-clamp-2 ${
                index === currentStage ? 'text-foreground' : 'text-foreground/60'
              }`}>{s.name}</div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
