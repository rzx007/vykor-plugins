import { expect, it, vi } from "vitest";
import { call, readReceipt } from "#ui/bridge.ts";
import { checkExport, exportDiagram, UnconfirmedExport } from "#ui/export.ts";

vi.mock("@excalidraw/excalidraw", () => ({ exportToBlob: vi.fn(), exportToSvg: vi.fn() }));
vi.mock("#ui/bridge.ts", () => ({ call: vi.fn(), readReceipt: vi.fn() }));

it("queries an uncertain export by its original ID without writing again", async () => {
  vi.mocked(call).mockRejectedValueOnce(new Error("Connection closed"));
  const doc = { id: "first", title: "Drawing", revision: 3, updatedAt: 0, scene: { elements: [], appState: {}, files: {} } };
  const thrown = await exportDiagram({} as Parameters<typeof exportDiagram>[0], doc, "excalidraw", "drawing.excalidraw", false)
    .then(() => undefined, error => error);
  expect(thrown).toBeInstanceOf(UnconfirmedExport);
  const { input } = thrown as UnconfirmedExport;
  expect(call).toHaveBeenCalledWith("export_diagram", {
    id: doc.id, expectedRevision: doc.revision, operationId: input.operationId, path: "drawing.excalidraw", overwrite: false,
  });
  vi.mocked(readReceipt).mockResolvedValueOnce(null).mockResolvedValueOnce({
    id: doc.id, revision: doc.revision, operationId: input.operationId, saved: true, path: "verified/drawing.excalidraw",
  });
  await expect(checkExport(input)).rejects.toThrow(/原导出/);
  await expect(checkExport(input)).resolves.toBe("verified/drawing.excalidraw");
  expect(readReceipt).toHaveBeenCalledWith("export", doc.id, input.operationId);
  expect(call).toHaveBeenCalledTimes(1);
});
