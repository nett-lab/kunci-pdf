import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  previewOutputName,
} from "../format";

describe("format utilities", () => {
  it("formats byte sizes in Indonesian locale", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024 * 1024)).toBe("1,00 MB");
  });

  it("formats durations cleanly", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(65_000)).toBe("01:05");
    expect(formatDuration(3_661_000)).toBe("01:01:01");
  });

  it("formats processing speed", () => {
    expect(formatSpeed(0)).toBe("0 file/detik");
    expect(formatSpeed(42.3)).toBe("42 file/detik");
  });

  it("previews output filenames with prefix and suffix", () => {
    expect(previewOutputName("SlipGaji_Budi.pdf", "2026_", "_LOCKED")).toBe(
      "2026_SlipGaji_Budi_LOCKED.pdf"
    );
  });
});
