import { describe, expect, it } from "vitest";
import { dataUrlToBytes, dataUrlToFile } from "./portfolio-local-migration";

describe("portfolio local migration data conversion", () => {
  it("reconstructs the exact bytes and MIME type from a base64 data URL", () => {
    const dataUrl = "data:application/pdf;base64,JVBERi0xLjQ=";
    const file = dataUrlToFile(dataUrl, "sample.pdf");
    expect(file.name).toBe("sample.pdf");
    expect(file.type).toBe("application/pdf");
    expect(Array.from(dataUrlToBytes(dataUrl))).toEqual([
      37, 80, 68, 70, 45, 49, 46, 52,
    ]);
  });

  it("decodes percent-encoded text data URLs", () => {
    const dataUrl = "data:text/plain,hello%20RothVan";
    expect(new TextDecoder().decode(dataUrlToBytes(dataUrl))).toBe("hello RothVan");
    expect(dataUrlToFile(dataUrl, "note.txt").type).toBe("text/plain");
  });

  it("rejects non-data URL sources", () => {
    expect(() => dataUrlToFile("https://example.test/file.pdf", "file.pdf")).toThrow(
      "not a valid data URL",
    );
  });
});
