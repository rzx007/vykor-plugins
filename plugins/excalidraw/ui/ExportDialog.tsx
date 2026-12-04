import { useEffect, useRef, useState } from "react";
import type { Translate } from "#ui/DocumentMenu.tsx";
import { DiagramError } from "#excalidraw/contract.ts";

export function ExportDialog({
  title,
  onExport,
  onClose,
  pendingExport,
  onCheck,
  t,
}: {
  title: string;
  onExport(format: string, path: string, overwrite: boolean): Promise<string>;
  onClose(): void;
  pendingExport?: { format: string; path: string; overwrite: boolean };
  onCheck(): Promise<string>;
  t: Translate;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [format, setFormat] = useState(pendingExport?.format ?? "excalidraw");
  const [path, setPath] = useState(
    () => pendingExport?.path ?? `${title.replace(/[\\/:*?"<>|]/g, "_").trim() || "diagram"}.excalidraw`,
  );
  const [overwrite, setOverwrite] = useState(pendingExport?.overwrite ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(pendingExport ? t("导出结果待核实。", "Export outcome is unconfirmed.") : "");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const submit = async () => {
    if (pending.current || (!pendingExport && !input.current?.reportValidity())) return;
    if (!path.trim()) { setError(t("请输入文件路径。", "Enter a file path.")); return; }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (pendingExport) await onCheck();
      else await onExport(format, path, overwrite);
      dialog.current?.close();
    } catch (error) {
      setError(
        error instanceof DiagramError && error.code === "file_exists"
          ? t("同名文件已存在。请修改文件名，或勾选“覆盖同名文件”。", "A file with this name exists. Choose another name or enable overwrite.")
          : error instanceof Error ? error.message : String(error),
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="panel-dialog text-ui-base"
      aria-labelledby="export-title"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.nativeEvent.isComposing && event.target === input.current) {
          event.preventDefault(); void submit();
        }
      }}
      onCancel={(event) => {
        if (pending.current) event.preventDefault();
      }}
      onClose={onClose}
    >
      <div className="dialog-fields">
        <h2 id="export-title" className="text-ui-base">
          {t("导出画板", "Export diagram")}
        </h2>
        <label htmlFor="export-format">{t("格式", "Format")}</label>
        <select
          id="export-format"
          autoFocus
          disabled={busy || !!pendingExport}
          value={format}
          onChange={(event) => {
            const next = event.target.value;
            setFormat(next);
            setPath((value) => value.replace(/\.(excalidraw|png|svg)$/i, "") + `.${next}`);
          }}
        >
          <option value="excalidraw">
            {t("Excalidraw · 可继续编辑", "Excalidraw · Editable")}
          </option>
          <option value="png">PNG</option>
          <option value="svg">SVG</option>
        </select>
        <label htmlFor="export-path">{t("文件路径", "File path")}</label>
        <input
          ref={input}
          id="export-path"
          required
          disabled={busy || !!pendingExport}
          value={path}
          onChange={(event) => setPath(event.target.value)}
        />
        <p className="field-hint text-ui-sm">
          {t(
            "保存到当前工作区，可输入已有子目录。",
            "Save in this workspace or an existing subfolder.",
          )}
        </p>
        <label className="checkbox-label">
          <input
            type="checkbox"
            disabled={busy || !!pendingExport}
            checked={overwrite}
            onChange={(event) => setOverwrite(event.target.checked)}
          />
          {t("覆盖同名文件", "Overwrite existing file")}
        </label>
        {error && (
          <p className="dialog-error text-ui-sm" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" disabled={busy} onClick={() => { if (!pending.current) dialog.current?.close(); }}>
            {t("取消", "Cancel")}
          </button>
          <button id="export-button" type="button" className="primary-button" disabled={busy || !path.trim()} onClick={() => void submit()}>
            {pendingExport
              ? (busy ? t("正在核实…", "Checking…") : t("核实原导出", "Check original export"))
              : (busy ? t("导出中…", "Exporting…") : t("导出", "Export"))}
          </button>
        </div>
      </div>
    </dialog>
  );
}
