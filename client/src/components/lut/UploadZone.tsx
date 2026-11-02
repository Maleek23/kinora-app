import { useCallback, useState, useRef, useId } from "react";
import { CloudUpload, Loader2 } from "lucide-react";

interface UploadZoneProps {
  onImageUpload: (file: File) => void;
  isAnalyzing: boolean;
  multiple?: boolean;
  /** Narrows the stage copy and the file picker to what the mode accepts. */
  mode?: "image" | "video" | "pair";
}

/**
 * The stage. Dark, gridded, and deliberately plain: the reference frame is the
 * only thing that should draw the eye once it is loaded.
 */
export function UploadZone({
  onImageUpload,
  isAnalyzing,
  multiple = false,
  mode = "image",
}: UploadZoneProps) {
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(false);

      const files = Array.from(e.dataTransfer.files);
      const mediaFiles = files.filter(
        (file) => file.type.startsWith("image/") || file.type.startsWith("video/"),
      );

      if (multiple) {
        mediaFiles.forEach((file) => onImageUpload(file));
      } else if (mediaFiles[0]) {
        onImageUpload(mediaFiles[0]);
      }
    },
    [onImageUpload, multiple],
  );

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files ? Array.from(e.target.files) : [];

      if (multiple) {
        files.forEach((file) => onImageUpload(file));
      } else if (files[0]) {
        onImageUpload(files[0]);
      }
    },
    [onImageUpload, multiple],
  );

  return (
    <div
      className="relative flex min-h-[360px] cursor-pointer flex-col items-center justify-center overflow-hidden border transition-colors"
      style={{
        background: "#0d0d0c",
        borderColor: isDragging ? "#2a6b57" : "#2a2925",
      }}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onClick={() => !isAnalyzing && inputRef.current?.click()}
      data-testid="upload-zone"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      />

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={
          mode === "video"
            ? "video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo"
            : "image/jpeg,image/jpg,image/png,image/heic,image/heif,image/webp,image/tiff,image/tif"
        }
        onChange={handleFileSelect}
        className="hidden"
        disabled={isAnalyzing}
        multiple={multiple}
        data-testid="input-file"
      />

      <div className="relative z-10 flex max-w-2xl flex-col items-center gap-5 px-6 text-center">
        <div className="flex h-11 w-11 items-center justify-center border border-[#3a3833]">
          {isAnalyzing ? (
            <Loader2 className="h-5 w-5 animate-spin text-[#8fd3b8]" />
          ) : (
            <CloudUpload className="h-5 w-5 text-[#b9b5aa]" />
          )}
        </div>

        <div className="space-y-2">
          <h2 className="text-[22px] font-normal leading-tight tracking-[-0.02em] text-[#f2f0eb]">
            {isAnalyzing
              ? "Analyzing"
              : isDragging
                ? mode === "video"
                  ? "Drop to sample"
                  : "Drop to analyze"
                : multiple
                  ? "Upload frames"
                  : mode === "video"
                    ? "Drop a clip"
                    : "Drop a reference frame"}
          </h2>
          <p className="font-mono text-[10px] uppercase leading-relaxed tracking-[0.14em] text-[#8b877e]">
            {isAnalyzing
              ? mode === "video"
                ? "Reading frames across the clip"
                : "Reading colour distribution"
              : isDragging
                ? "Release to sample"
                : "or click to browse — nothing leaves this machine"}
          </p>
        </div>

        {!isAnalyzing && (
          <div className="flex flex-col items-center gap-4">
            <div className="font-mono text-[9px] tracking-[0.16em] text-[#87837a]">
              {mode === "video"
                ? "MP4 · MOV · WEBM · MKV"
                : "JPG · PNG · HEIC · WEBP · TIFF"}
            </div>
            <button
              type="button"
              className="pointer-events-auto border-0 bg-[#1b4d3e] px-5 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#f2f0eb] transition-colors hover:bg-[#143b30]"
              onClick={(e) => {
                e.stopPropagation();
                inputRef.current?.click();
              }}
              data-testid="button-select-file"
            >
              Select file
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
