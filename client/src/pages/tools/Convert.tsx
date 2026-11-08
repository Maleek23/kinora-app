import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Upload, Download, RefreshCw, CheckCircle, AlertCircle, Crown, Bookmark, Sparkles, Folder } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { BeforeAfterSlider } from "@/components/lut/BeforeAfterSlider";
import { LutFileUpload } from "@/components/lut/LutFileUpload";
import { Footer } from "@/components/layout/Footer";

interface Preset {
  id: number;
  name: string;
  format: string;
  folder: string | null;
  createdAt: string;
}

interface ParseResult {
  success: boolean;
  format: string;
  size: number;
  title?: string;
  errors: string[];
  warnings: string[];
  dataPoints: number;
}

export default function Convert() {
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const outputFormat = "cube"; // Always convert to .cube (industry standard, most compatible)
  const [gridSize, setGridSize] = useState<string>("auto");
  const [isConverting, setIsConverting] = useState(false);
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState("upload");
  const { toast } = useToast();
  const { user } = useAuth();
  
  const isPro = user && (user.tier === "pro" || user.tier === "studio");
  const isCreatorOrHigher = user && (user.tier === "creator" || user.tier === "pro" || user.tier === "studio");
  const canUseGridSize = (size: string) => {
    if (!user) return false;
    if (size === "auto" || size === "17") return true; // All tiers can use auto and 17³
    if (size === "33") return isCreatorOrHigher; // Creator+ can use 33³
    if (size === "65") return isPro; // Only Pro+ can use 65³
    return false;
  };

  // Fetch user's saved presets
  const { data: presets } = useQuery<Preset[]>({
    queryKey: ["/api/presets"],
    enabled: !!user,
  });

  const handleFileUpload = async (file: File) => {
    setUploadedFile(file);
    setParseResult(null);
    
    const formData = new FormData();
    formData.append("file", file);
    
    try {
      const response = await fetch("/api/lut/parse", {
        method: "POST",
        body: formData,
      });
      
      if (response.ok) {
        const result = await response.json();
        setParseResult(result);
        
        if (!result.success) {
          toast({
            title: "Invalid LUT File",
            description: result.errors.join(", "),
            variant: "destructive",
          });
        } else {
          toast({
            title: "LUT validated successfully",
            description: `Valid ${result.format.toUpperCase()} file detected`,
          });
        }
      } else {
        const error = await response.json();
        toast({
          title: "Validation failed",
          description: error.error || "Failed to parse LUT file",
          variant: "destructive",
        });
        
        setParseResult({
          success: false,
          format: "unknown",
          size: 0,
          errors: [error.error || "Failed to parse LUT file"],
          warnings: [],
          dataPoints: 0
        });
      }
    } catch (error) {
      console.error("Parse error:", error);
      toast({
        title: "Validation failed",
        description: "An error occurred while validating the file",
        variant: "destructive",
      });
      
      setParseResult({
        success: false,
        format: "unknown",
        size: 0,
        errors: ["An error occurred while validating the file"],
        warnings: [],
        dataPoints: 0
      });
    }
  };

  const handleConvert = async () => {
    if (!uploadedFile) return;

    setIsConverting(true);
    
    try {
      const formData = new FormData();
      formData.append("file", uploadedFile);
      formData.append("targetFormat", outputFormat);
      
      if (gridSize !== "auto") {
        formData.append("gridSize", gridSize);
      }
      
      const response = await fetch("/api/lut/convert", {
        method: "POST",
        body: formData,
      });

      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        
        const contentDisposition = response.headers.get("Content-Disposition");
        const filenameMatch = contentDisposition?.match(/filename="(.+)"/);
        const filename = filenameMatch ? filenameMatch[1] : `converted.${outputFormat}`;
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        toast({
          title: "Conversion successful",
          description: `LUT converted to ${outputFormat.toUpperCase()} format`,
        });
      } else {
        const error = await response.json();
        toast({
          title: "Conversion failed",
          description: error.error || "Failed to convert LUT file",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Conversion error:", error);
      toast({
        title: "Conversion failed",
        description: "An error occurred during conversion",
        variant: "destructive",
      });
    } finally {
      setIsConverting(false);
    }
  };

  const handleApplyPreset = async (presetId: number, presetName: string, presetFormat: string) => {
    try {
      const response = await fetch(`/api/presets/${presetId}/download`);
      
      if (!response.ok) {
        toast({
          title: "Failed to load preset",
          description: "Could not download preset data",
          variant: "destructive",
        });
        return;
      }
      
      const blob = await response.blob();
      const filename = `${presetName.replace(/[^a-zA-Z0-9]/g, '_')}.${presetFormat}`;
      
      const file = new File([blob], filename, { type: blob.type });
      setUploadedFile(file);
      
      const formData = new FormData();
      formData.append("file", file);
      
      const parseResponse = await fetch("/api/lut/parse", {
        method: "POST",
        body: formData,
      });
      
      if (!parseResponse.ok) {
        setParseResult(null);
        setUploadedFile(null);
        toast({
          title: "Failed to parse preset",
          description: "The preset file could not be parsed",
          variant: "destructive",
        });
        return;
      }
      
      const result = await parseResponse.json();
      
      if (!result.success) {
        setParseResult(result);
        toast({
          title: "Invalid preset",
          description: result.error || "The preset file is not a valid LUT",
          variant: "destructive",
        });
        return;
      }
      
      setParseResult(result);
      setActiveTab("upload");
      
      toast({
        title: "Preset loaded",
        description: `${presetName} is ready for conversion`,
      });
    } catch (error) {
      console.error("Apply preset error:", error);
      toast({
        title: "Failed to load preset",
        description: "An error occurred while loading the preset",
        variant: "destructive",
      });
    }
  };

  const handleDownloadPreset = async (presetId: number) => {
    try {
      const response = await fetch(`/api/presets/${presetId}/download`);
      
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        
        const contentDisposition = response.headers.get("Content-Disposition");
        const filenameMatch = contentDisposition?.match(/filename="(.+)"/);
        const filename = filenameMatch ? filenameMatch[1] : `preset.cube`;
        
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        toast({
          title: "Preset downloaded",
          description: `Downloaded ${filename}`,
        });
      } else {
        toast({
          title: "Download failed",
          description: "Failed to download preset",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Download error:", error);
      toast({
        title: "Download failed",
        description: "An error occurred during download",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="min-h-screen bg-background relative">
      <div className="relative z-10 max-w-5xl mx-auto space-y-8">
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid w-full grid-cols-2 mb-6 bg-muted">
          <TabsTrigger value="upload" data-testid="tab-upload" className="data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm">
            <Upload className="w-4 h-4 mr-2" />
            Upload LUT
          </TabsTrigger>
          <TabsTrigger value="presets" data-testid="tab-presets" disabled={!user} className="data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm">
            <Bookmark className="w-4 h-4 mr-2" />
            My Presets {!user && "(Login Required)"}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="upload">
          <Card className="border-border bg-card hover-elevate transition-all duration-300">
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-primary/10">
                  <RefreshCw className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <CardTitle>Convert LUT Format</CardTitle>
                  <CardDescription>
                    Read a .cube, .3dl or .lut and re-export it as .cube
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {parseResult && (
                <Alert variant={parseResult.success ? "default" : "destructive"} className="border-l-4">
                  {parseResult.success ? (
                    <CheckCircle className="h-4 w-4" />
                  ) : (
                    <AlertCircle className="h-4 w-4" />
                  )}
                  <AlertDescription>
                    {parseResult.success ? (
                      <>
                        <span className="font-semibold">Valid {parseResult.format.toUpperCase()} file</span> - {parseResult.size}×{parseResult.size}×{parseResult.size} grid ({parseResult.dataPoints.toLocaleString()} points)
                        {parseResult.warnings.length > 0 && (
                          <div className="mt-2 text-sm text-muted-foreground">
                            Warnings: {parseResult.warnings.join(", ")}
                          </div>
                        )}
                      </>
                    ) : (
                      <>Invalid LUT: {parseResult.errors.join(", ")}</>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {/* Upload Zone */}
              <LutFileUpload
                onFileUpload={handleFileUpload}
                isProcessing={false}
                uploadedFile={uploadedFile}
                acceptedFormats={[".cube", ".3dl", ".lut"]}
              />

              {/* Output Format - Always .cube */}
              <Alert className="bg-primary/5 border-primary/20">
                <Sparkles className="w-4 h-4 text-primary" />
                <AlertDescription className="text-sm">
                  <span className="font-semibold">Output: .cube format</span>
                  <br />
                  Industry standard 3D LUT format. Compatible with Adobe Premiere Pro, Final Cut Pro, DaVinci Resolve. Variable grid sizes (17³, 33³, 65³).
                </AlertDescription>
              </Alert>

              {/* Grid Size Selector (Creator+ Feature) */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <label className="text-sm font-semibold">Grid Size</label>
                  {isPro ? (
                    <Badge className="bg-primary text-primary-foreground border-0">
                      <Crown className="w-3 h-3 mr-1" />Pro
                    </Badge>
                  ) : isCreatorOrHigher ? (
                    <Badge className="bg-primary text-primary-foreground border-0">
                      <Sparkles className="w-3 h-3 mr-1" />Creator
                    </Badge>
                  ) : (
                    <Badge variant="outline">
                      <Crown className="w-3 h-3 mr-1" />Creator+ Feature
                    </Badge>
                  )}
                </div>
                <Select 
                  value={gridSize} 
                  onValueChange={setGridSize}
                  disabled={!isCreatorOrHigher}
                >
                  <SelectTrigger data-testid="select-grid-size" aria-label="Output grid size" className="bg-muted/30">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto (keep original)</SelectItem>
                    <SelectItem value="17">17×17×17 (Standard)</SelectItem>
                    <SelectItem value="33" disabled={!isCreatorOrHigher}>
                      33×33×33 (High Quality){!isCreatorOrHigher && " - Creator+"}
                    </SelectItem>
                    <SelectItem value="65" disabled={!isPro}>
                      65×65×65 (Ultra Quality){!isPro && " - Pro Only"}
                    </SelectItem>
                  </SelectContent>
                </Select>
                {!isCreatorOrHigher ? (
                  <p className="text-xs text-muted-foreground">
                    Upgrade to Creator ($7/mo) for custom grid sizes (17³, 33³)
                  </p>
                ) : !isPro && (
                  <p className="text-xs text-muted-foreground">
                    Upgrade to Pro ($12/mo) for ultra quality 65³ grid size
                  </p>
                )}
              </div>

              {/* Convert Button */}
              <Button 
                className="w-full bg-primary hover:opacity-90 transition-opacity"
                size="lg"
                onClick={handleConvert}
                disabled={!uploadedFile || isConverting || !parseResult?.success}
                data-testid="button-convert"
              >
                {isConverting ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" />
                    Converting...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 mr-2" />
                    Convert LUT
                  </>
                )}
              </Button>
              {uploadedFile && !parseResult?.success && (
                <p className="text-sm text-destructive text-center">
                  File validation failed. Please upload a valid LUT file.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="presets">
          <Card className="border-chart-2/30 bg-card">
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-primary/10">
                  <Bookmark className="w-5 h-5 text-chart-2" />
                </div>
                <div className="flex-1">
                  <CardTitle>My Saved Presets</CardTitle>
                  <CardDescription>
                    Load and download your saved LUT presets
                    {isCreatorOrHigher && " • Organized by folders"}
                  </CardDescription>
                </div>
                {isCreatorOrHigher && (
                  <Badge className="bg-primary text-primary-foreground border-0">
                    <Sparkles className="w-3 h-3 mr-1" />Creator+
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {!presets || presets.length === 0 ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-primary/10 flex items-center justify-center">
                    <Bookmark className="w-8 h-8 text-muted-foreground" />
                  </div>
                  <p className="text-muted-foreground">
                    No saved presets yet. Convert a LUT and save it from the dashboard.
                  </p>
                </div>
              ) : isCreatorOrHigher && Array.isArray(presets) ? (
                // Creator+ view with folder organization
                <div className="space-y-4">
                  {(() => {
                    // Group presets by folder
                    const folderMap: Record<string, Preset[]> = {};
                    presets.forEach((preset) => {
                      const folderName = preset.folder || "Uncategorized";
                      if (!folderMap[folderName]) {
                        folderMap[folderName] = [];
                      }
                      folderMap[folderName].push(preset);
                    });
                    
                    const folders = Object.keys(folderMap).sort((a, b) => {
                      if (a === "Uncategorized") return 1;
                      if (b === "Uncategorized") return -1;
                      return a.localeCompare(b);
                    });

                    return (
                      <Accordion type="multiple" defaultValue={folders} className="space-y-2">
                        {folders.map((folderName) => (
                          <AccordionItem key={folderName} value={folderName} className="border rounded-lg bg-background/30">
                            <AccordionTrigger className="px-4 hover:no-underline" data-testid={`folder-${folderName}`}>
                              <div className="flex items-center gap-2">
                                <Folder className="w-4 h-4 text-primary" />
                                <span className="font-semibold">{folderName}</span>
                                <Badge variant="secondary" className="ml-2">
                                  {folderMap[folderName].length}
                                </Badge>
                              </div>
                            </AccordionTrigger>
                            <AccordionContent className="px-4 pb-4 space-y-2">
                              {folderMap[folderName].map((preset) => (
                                <Card key={preset.id} className={`hover-elevate transition-all duration-300 ${selectedPreset === preset.id ? 'border-primary ring-2 ring-primary/20' : ''}`}>
                                  <CardContent className="flex items-center justify-between gap-3 p-4">
                                    <div className="flex-1">
                                      <h3 className="font-semibold">{preset.name}</h3>
                                      <p className="text-sm text-muted-foreground">
                                        {preset.format.toUpperCase()} • {new Date(preset.createdAt).toLocaleDateString()}
                                      </p>
                                    </div>
                                    <div className="flex gap-2">
                                      <Button
                                        size="sm"
                                        onClick={() => handleApplyPreset(preset.id, preset.name, preset.format)}
                                        data-testid={`button-apply-preset-${preset.id}`}
                                        className="bg-primary"
                                      >
                                        <Upload className="w-4 h-4 mr-2" />
                                        Apply
                                      </Button>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => handleDownloadPreset(preset.id)}
                                        data-testid={`button-download-preset-${preset.id}`}
                                      >
                                        <Download className="w-4 h-4" />
                                      </Button>
                                    </div>
                                  </CardContent>
                                </Card>
                              ))}
                            </AccordionContent>
                          </AccordionItem>
                        ))}
                      </Accordion>
                    );
                  })()}
                </div>
              ) : Array.isArray(presets) ? (
                // Free tier view (flat list)
                <div className="space-y-3">
                  {presets.map((preset) => (
                    <Card key={preset.id} className={`hover-elevate transition-all duration-300 ${selectedPreset === preset.id ? 'border-primary ring-2 ring-primary/20' : ''}`}>
                      <CardContent className="flex items-center justify-between gap-3 p-4">
                        <div className="flex-1">
                          <h3 className="font-semibold">{preset.name}</h3>
                          <p className="text-sm text-muted-foreground">
                            {preset.format.toUpperCase()} • {new Date(preset.createdAt).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={() => handleApplyPreset(preset.id, preset.name, preset.format)}
                            data-testid={`button-apply-preset-${preset.id}`}
                            className="bg-primary"
                          >
                            <Upload className="w-4 h-4 mr-2" />
                            Apply
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDownloadPreset(preset.id)}
                            data-testid={`button-download-preset-${preset.id}`}
                          >
                            <Download className="w-4 h-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      
      <Footer />
      </div>
    </div>
  );
}
