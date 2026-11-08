import { z } from "zod";
import { normalizeTier, type TierType } from "@shared/tiers";

// Password complexity requirements
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number");

// Validate password complexity
export function validatePassword(password: string): { valid: boolean; errors: string[] } {
  const result = passwordSchema.safeParse(password);
  
  if (result.success) {
    return { valid: true, errors: [] };
  }
  
  return {
    valid: false,
    errors: result.error.errors.map((err) => err.message),
  };
}

// File size limits based on tier (in bytes)
export const FILE_SIZE_LIMITS = {
  free: 25 * 1024 * 1024, // 25MB
  plus: 50 * 1024 * 1024, // 50MB
  pro: 100 * 1024 * 1024, // 100MB
};

// Feature limits by tier
export const TIER_FEATURES = {
  free: {
    // LUT Generation
    gridSizes: ["17", "33"], // 33-cube Rec.709 LUTs, 3 a month
    outputFormats: [".cube"], // Only .cube export
    precision: ["8", "10", "12"], // All precision levels
    
    // Conversion - Can convert supported formats TO .cube only
    conversionSourceFormats: [".cube", ".3dl", ".lut", ".look"], // Can convert FROM any standard format
    conversionDestFormats: [".cube"], // Can convert TO .cube only
    
    // Analysis
    analysisFeatures: {
      bandingDetection: true, // Preview only
      fullAnalysis: false,
      qualityMetrics: false,
    },
    
    // Presets
    savedPresets: 3, // 1-3 presets saved
    
    // Batch
    batchSize: 1,
    
    // Special Features
    folderOrganization: false,
    priorityQueue: false,
    lightroomPresets: false,
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
  },
  plus: {
    // Kinora Plus ($4.99/mo); stored as "creator" on older accounts
    gridSizes: ["17", "33"], // Up to 33x33x33
    outputFormats: [".cube", ".3dl", ".look"], // 3 professional formats
    precision: ["8", "10", "12"],
    
    // Conversion - Can convert FROM/TO .cube, .3dl, and .look
    conversionSourceFormats: [".cube", ".3dl", ".look"],
    conversionDestFormats: [".cube", ".3dl", ".look"],
    
    // Analysis
    analysisFeatures: {
      bandingDetection: true,
      fullAnalysis: false,
      qualityMetrics: false,
    },
    
    // Presets
    savedPresets: 30, // 20-30 presets
    
    // Batch
    batchSize: 1, // No batch processing - Pro tier feature
    
    // Special Features
    folderOrganization: true,
    priorityQueue: true,
    lightroomPresets: true, // Early access
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
  },
  pro: {
    // LUT Generation
    gridSizes: ["17", "33", "65"], // All grid sizes
    outputFormats: [".cube", ".3dl", ".lut", ".look", ".xmp", ".dctl"], // All formats
    precision: ["8", "10", "12"],
    
    // Conversion - Bidirectional (note: .xmp is export-only, not convertible)
    conversionSourceFormats: [".cube", ".3dl", ".lut", ".look"], // Can convert FROM any standard format
    conversionDestFormats: [".cube", ".3dl", ".lut", ".look"], // Can convert TO any standard format
    
    // Analysis
    analysisFeatures: {
      bandingDetection: true,
      fullAnalysis: true,
      qualityMetrics: true,
    },
    
    // Presets
    savedPresets: Infinity, // Unlimited presets
    
    // Batch
    batchSize: 10, // Batch processing
    
    // Special Features
    folderOrganization: true,
    priorityQueue: true,
    lightroomPresets: true,
    customBranding: false,
    teamSharing: false,
    aiGrading: false,
  },
};

// Helper to check if a feature is available for a tier
export function hasFeature(tier: TierType | string, feature: string, value?: string): boolean {
  const features = TIER_FEATURES[normalizeTier(tier)];
  
  if (feature === "gridSize") {
    return features.gridSizes.includes(value || "");
  }
  
  if (feature === "outputFormat") {
    return features.outputFormats.includes(value || "");
  }
  
  if (feature === "conversionSourceFormat") {
    return features.conversionSourceFormats.includes(value || "");
  }
  
  if (feature === "conversionDestFormat") {
    return features.conversionDestFormats.includes(value || "");
  }
  
  if (feature === "fullAnalysis") {
    return features.analysisFeatures.fullAnalysis;
  }
  
  return false;
}

// Helper to validate conversion is allowed for tier
export function canConvert(tier: TierType | string, sourceFormat: string, destFormat: string): boolean {
  const features = TIER_FEATURES[normalizeTier(tier)];
  return features.conversionSourceFormats.includes(sourceFormat) && 
         features.conversionDestFormats.includes(destFormat);
}
