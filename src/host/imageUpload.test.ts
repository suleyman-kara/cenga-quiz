import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { uploadBytes } from "firebase/storage";
import { IMAGE_LIMITS, checkImageFile, fitWithin, uploadQuizImage } from "./imageUpload";

vi.mock("../storage", () => ({ storage: {} }));
vi.mock("firebase/storage", () => ({
  ref: (_storage: unknown, path: string) => ({ path }),
  uploadBytes: vi.fn(),
  getDownloadURL: async (target: { path: string }) => `https://storage.example/${target.path}`,
}));

describe("fitWithin", () => {
  it("keeps small images as they are", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });
  it("scales the longer side down to the limit, keeping the aspect ratio", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(1000, 5000, 1600)).toEqual({ width: 320, height: 1600 });
  });
});

describe("checkImageFile", () => {
  const file = (type: string, size: number) => ({ type, size }) as File;
  it("accepts PNG / JPEG / WebP / GIF up to the input limit", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp", "image/gif"]) expect(checkImageFile(file(type, 1000))).toBeNull();
  });
  it("names the problem otherwise", () => {
    expect(checkImageFile(file("image/svg+xml", 10))).toBe("type");
    expect(checkImageFile(file("application/pdf", 10))).toBe("type");
    expect(checkImageFile(file("image/png", IMAGE_LIMITS.maxInputBytes + 1))).toBe("size");
  });
});

describe("uploadQuizImage: encoding", () => {
  const MB = 1024 * 1024;
  /** what lies on the canvas, bottom first */
  let layers: string[];
  /** every toBlob call, with the layers it encoded */
  let encoded: { type: string; quality: number; layers: string[] }[];

  /**
   * jsdom has neither canvas nor createImageBitmap. By spec, toBlob with a type the browser cannot
   * encode gives a PNG (not null): that is what a browser without WebP encoding does.
   */
  function fakeBrowser({ webp, sizes }: { webp: boolean; sizes: (type: string, quality: number) => number }) {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 4000, height: 3000, close: () => {} }));
    const ctx = {
      globalCompositeOperation: "source-over",
      fillStyle: "#000000",
      drawImage() {
        layers.push("picture");
      },
      fillRect() {
        if (this.globalCompositeOperation === "destination-over") layers.unshift(this.fillStyle);
        else layers.push(this.fillStyle);
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, requested = "image/png", quality = 1) => {
      encoded.push({ type: requested, quality: quality as number, layers: [...layers] });
      const type = requested === "image/webp" && !webp ? "image/png" : requested;
      done(new Blob([new Uint8Array(sizes(type, quality as number))], { type }));
    });
  }

  const photo = () => new File([new Uint8Array(10)], "foto.png", { type: "image/png" });
  const uploaded = () => vi.mocked(uploadBytes).mock.calls[0][1] as Blob;

  beforeEach(() => {
    layers = [];
    encoded = [];
    vi.mocked(uploadBytes).mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uploads WebP where the browser can encode it, leaving transparency alone", async () => {
    fakeBrowser({ webp: true, sizes: () => 1000 });
    await expect(uploadQuizImage("h1", photo())).resolves.toMatch(/\.webp$/);
    expect(uploaded().type).toBe("image/webp");
    expect(encoded).toEqual([{ type: "image/webp", quality: 0.85, layers: ["picture"] }]);
  });

  it("without WebP encoding, uploads a JPEG instead of the PNG the browser hands back", async () => {
    fakeBrowser({ webp: false, sizes: (type) => (type === "image/png" ? 5 * MB : MB) });
    await expect(uploadQuizImage("h1", photo())).resolves.toMatch(/\.jpg$/);
    expect(uploaded().type).toBe("image/jpeg");
  });

  it("gives the JPEG a white background, so transparent areas do not turn black", async () => {
    fakeBrowser({ webp: false, sizes: () => 1000 });
    await uploadQuizImage("h1", photo());
    expect(encoded.at(-1)).toEqual({ type: "image/jpeg", quality: 0.85, layers: ["#ffffff", "picture"] });
  });

  it("without WebP encoding, lowers the JPEG quality until the picture fits", async () => {
    fakeBrowser({ webp: false, sizes: (type, quality) => (type === "image/jpeg" && quality < 0.6 ? MB : 3 * MB) });
    await uploadQuizImage("h1", photo());
    expect(uploaded().type).toBe("image/jpeg");
    expect(encoded.filter((e) => e.type === "image/jpeg").map((e) => e.quality)).toEqual([0.85, 0.7, 0.55]);
  });
});
