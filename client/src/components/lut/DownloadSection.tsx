import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Download, RotateCcw } from "lucide-react";

interface DownloadSectionProps {
  lutData: string;
  defaultFilename: string;
  format: string;
  previewData?: string;
  onReset: () => void;
}

export function DownloadSection({
  lutData,
  defaultFilename,
  format,
  previewData,
  onReset,
}: DownloadSectionProps) {
  const [filename, setFilename] = useState(defaultFilename);
  
  // Update filename when defaultFilename prop changes
  useEffect(() => {
    setFilename(defaultFilename);
  }, [defaultFilename]);

  const handleDownload = () => {
    const blob = new Blob([lutData], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPreview = () => {
    if (!previewData) return;
    const a = document.createElement("a");
    a.href = previewData;
    const previewFilename = filename.replace(/\.[^/.]+$/, "_preview.jpg");
    a.download = previewFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const sizeKb = new Blob([lutData]).size / 1024;
  const size = sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(sizeKb))} KB`;

  return (
    <section className="studio-ready" data-testid="lut-ready">
      <p className="studio-kicker">Export · .{format.toLowerCase().replace(/^\./, "")}</p>
      <h3>Your LUT is ready</h3>
      <span className="studio-meta" data-testid="lut-ready-meta">
        {filename} · {size}
      </span>

      <div className="mt-4 space-y-2">
        <label className="text-sm font-medium" htmlFor="lut-filename">Filename</label>
        <Input
          id="lut-filename"
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          data-testid="input-filename"
        />
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button className="flex-1" onClick={handleDownload} data-testid="button-download">
            <Download className="w-4 h-4 mr-2" />
            Download LUT
          </Button>
          <Button variant="outline" onClick={onReset} data-testid="button-reset">
            <RotateCcw className="w-4 h-4 mr-2" />
            Start over
          </Button>
        </div>
        {previewData && (
          <Button
            variant="secondary"
            className="w-full"
            onClick={handleDownloadPreview}
            data-testid="button-download-preview"
          >
            <Download className="w-4 h-4 mr-2" />
            Download Preview Image
          </Button>
        )}
      </div>
    </section>
  );
}
