import Tool from "@/pages/tools/Tool";

/**
 * Create LUT (/studio): the pipeline desk (rail / working area / readouts)
 * rendered by Tool, sitting inside the shared app shell.
 */
export default function Studio() {
  return <Tool embedded />;
}
