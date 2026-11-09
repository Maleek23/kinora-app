import fs from "node:fs";
import path from "node:path";

/**
 * A small JSON document on disk for the no-database setup (development, tests,
 * the single-container Docker image). Writes go to a temp file and are renamed
 * into place; bursts are batched unless `now` is asked for.
 */
export class JsonFile<T extends object> {
  readonly file: string;
  data: T;
  private timer: NodeJS.Timeout | null = null;

  constructor(name: string, empty: () => T) {
    const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
    this.file = path.join(dir, name);
    this.data = empty();
    try {
      if (fs.existsSync(this.file)) this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, "utf8")) };
    } catch (error) {
      console.error(`[${name}] load failed, starting empty:`, error);
    }
  }

  save(now = false) {
    const write = () => {
      this.timer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file + ".tmp", JSON.stringify(this.data), "utf8");
        fs.renameSync(this.file + ".tmp", this.file);
      } catch (error) {
        console.error(`[${path.basename(this.file)}] save failed:`, error);
      }
    };
    if (now) { if (this.timer) clearTimeout(this.timer); write(); return; }
    if (!this.timer) this.timer = setTimeout(write, 300);
  }
}

/** Rows from db.execute(): node-postgres returns { rows }, the Neon HTTP driver an array. */
export const rowsOf = <R = Record<string, unknown>>(r: unknown): R[] => ((r as { rows?: unknown[] }).rows ?? (r as unknown[])) as R[];
