import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PAPER_SIZES,
  POSTER_GRIDS,
  captureViewportSnapshotCanvas,
  computeTiledPosterPlan,
  exportPosterPdf,
  exportPosterPng,
  formatDmsShort,
  renderPosterPreview,
  type PageOrientation,
  type PaperSizeId,
  type PosterExportOptions,
} from '../lib/exportMap';
import { PRESET_SHORT_LABELS, type MapStylePreset } from '../types/map';

interface PosterStudioModalProps {
  open: boolean;
  preset: MapStylePreset;
  defaultTitle: string | null;
  lat: number;
  lng: number;
  zoom: number;
  bearing: number;
  onClose: () => void;
  onExported: (msg: string) => void;
}

export function PosterStudioModal({
  open,
  preset,
  defaultTitle,
  lat,
  lng,
  zoom,
  bearing,
  onClose,
  onExported,
}: PosterStudioModalProps) {
  const [layoutMode, setLayoutMode] = useState<'single' | 'tiled'>('single');
  const [paper, setPaper] = useState<PaperSizeId>('letter');
  const [orientation, setOrientation] = useState<PageOrientation>('landscape');
  const [gridId, setGridId] = useState<string>('2x2');
  const [overlapIn, setOverlapIn] = useState<number>(0.25);
  const [frame, setFrame] = useState<boolean>(true);
  const [cropMarks, setCropMarks] = useState<boolean>(true);
  const [pageLabels, setPageLabels] = useState<boolean>(true);
  const [includeIndex, setIncludeIndex] = useState<boolean>(true);
  const [title, setTitle] = useState<string>('');
  const [subtitle, setSubtitle] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const snapshotRef = useRef<ReturnType<typeof captureViewportSnapshotCanvas>>(null);

  // Capture clean snapshot + manage focus entry/return cleanly
  useEffect(() => {
    if (!open) {
      snapshotRef.current = null;
      returnFocusRef.current?.focus?.();
      returnFocusRef.current = null;
      return;
    }
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    setTitle(defaultTitle || PRESET_SHORT_LABELS[preset]);
    setSubtitle(`${formatDmsShort(lat, 'N', 'S')} · ${formatDmsShort(lng, 'E', 'W')}`);
    snapshotRef.current = captureViewportSnapshotCanvas(2800);
    window.requestAnimationFrame(() => {
      modalRef.current?.focus();
    });
  }, [open, defaultTitle, preset, lat, lng]);

  // Escape dismissal & Tab focus containment while dialog is open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === modalRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const activeGrid = useMemo(() => {
    if (layoutMode === 'single') return { cols: 1, rows: 1 };
    const found = POSTER_GRIDS.find((g) => g.id === gridId) ?? POSTER_GRIDS[0];
    return { cols: found.cols, rows: found.rows };
  }, [layoutMode, gridId]);

  const plan = useMemo(
    () =>
      computeTiledPosterPlan({
        paper,
        orientation,
        cols: activeGrid.cols,
        rows: activeGrid.rows,
        overlapIn,
      }),
    [paper, orientation, activeGrid.cols, activeGrid.rows, overlapIn]
  );

  const exportOpts: PosterExportOptions = useMemo(
    () => ({
      preset,
      title,
      subtitle,
      lat,
      lng,
      zoom,
      bearing,
      paper,
      orientation,
      cols: activeGrid.cols,
      rows: activeGrid.rows,
      overlapIn,
      frame,
      cropMarks,
      pageLabels,
      includeIndex,
    }),
    [
      preset,
      title,
      subtitle,
      lat,
      lng,
      zoom,
      bearing,
      paper,
      orientation,
      activeGrid.cols,
      activeGrid.rows,
      overlapIn,
      frame,
      cropMarks,
      pageLabels,
      includeIndex,
    ]
  );

  // Debounce preview rasterization so typing Title/Subtitle never stalls main-thread INP
  const hasRenderedInitialRef = useRef(false);
  useEffect(() => {
    if (!open || !previewRef.current) {
      hasRenderedInitialRef.current = false;
      return;
    }
    if (!hasRenderedInitialRef.current) {
      hasRenderedInitialRef.current = true;
      renderPosterPreview(previewRef.current, exportOpts, snapshotRef.current);
      return;
    }
    const timer = window.setTimeout(() => {
      if (previewRef.current) {
        renderPosterPreview(previewRef.current, exportOpts, snapshotRef.current);
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [open, exportOpts]);

  if (!open) return null;

  const totalPdfPages =
    layoutMode === 'tiled' ? plan.tiles.length + (includeIndex ? 1 : 0) : 1;

  const handleDownloadPdf = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ok = await exportPosterPdf(exportOpts, snapshotRef.current);
      onExported(
        ok
          ? layoutMode === 'tiled'
            ? `Saved ${totalPdfPages}-page PDF`
            : 'Saved Poster PDF'
          : 'Export unavailable'
      );
      if (ok) onClose();
    } catch {
      onExported('Export unavailable');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPng = () => {
    if (busy) return;
    const ok = exportPosterPng(exportOpts, snapshotRef.current);
    onExported(ok ? 'Saved Poster PNG' : 'Export unavailable');
    if (ok) onClose();
  };

  return (
    <div className="poster-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={modalRef}
        tabIndex={-1}
        className="poster-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="poster-dialog-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="poster-header">
          <h2 id="poster-dialog-title" className="poster-title">Poster</h2>
          <span className="poster-dim-badge tabular">
            {plan.assembledWIn.toFixed(1)}&Prime;×{plan.assembledHIn.toFixed(1)}&Prime;
            {layoutMode === 'tiled' ? ` · ${plan.tiles.length} sheets` : ''}
          </span>
          <button
            type="button"
            className="icon-btn poster-close-btn"
            onClick={onClose}
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <div className="poster-body">
          <div className="poster-preview-wrap">
            <canvas ref={previewRef} width={560} height={260} className="poster-preview-canvas" />
          </div>

          <fieldset className="props-group">
            <legend className="props-legend">Layout</legend>
            <div className="segment-row">
              <button
                type="button"
                className={`segment-btn ${layoutMode === 'single' ? 'active' : ''}`}
                aria-pressed={layoutMode === 'single'}
                onClick={() => setLayoutMode('single')}
              >
                Single
              </button>
              <button
                type="button"
                className={`segment-btn ${layoutMode === 'tiled' ? 'active' : ''}`}
                aria-pressed={layoutMode === 'tiled'}
                onClick={() => setLayoutMode('tiled')}
              >
                Multi-Page
              </button>
            </div>
          </fieldset>

          <fieldset className="props-group">
            <legend className="props-legend">Paper</legend>
            <div className="poster-btn-row">
              {PAPER_SIZES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`segment-btn ${paper === p.id ? 'active' : ''}`}
                  aria-pressed={paper === p.id}
                  onClick={() => setPaper(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="segment-row" style={{ marginTop: 6 }}>
              <button
                type="button"
                className={`segment-btn ${orientation === 'landscape' ? 'active' : ''}`}
                aria-pressed={orientation === 'landscape'}
                onClick={() => setOrientation('landscape')}
              >
                Landscape
              </button>
              <button
                type="button"
                className={`segment-btn ${orientation === 'portrait' ? 'active' : ''}`}
                aria-pressed={orientation === 'portrait'}
                onClick={() => setOrientation('portrait')}
              >
                Portrait
              </button>
            </div>
          </fieldset>

          {layoutMode === 'tiled' && (
            <>
              <fieldset className="props-group">
                <legend className="props-legend">Grid</legend>
                <div className="poster-btn-row">
                  {POSTER_GRIDS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={`segment-btn ${gridId === g.id ? 'active' : ''}`}
                      aria-pressed={gridId === g.id}
                      onClick={() => setGridId(g.id)}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="props-group">
                <legend className="props-legend">Marks</legend>
                <div className="poster-overlap-row">
                  <span className="poster-inline-label">Overlap</span>
                  <div className="segment-row" style={{ flex: 1 }}>
                    {[0, 0.25, 0.5].map((ov) => (
                      <button
                        key={ov}
                        type="button"
                        className={`segment-btn ${overlapIn === ov ? 'active' : ''}`}
                        aria-pressed={overlapIn === ov}
                        onClick={() => setOverlapIn(ov)}
                      >
                        {ov === 0 ? 'None' : `${ov}"`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="poster-checks-row">
                  <label className="props-check" htmlFor="poster-crop-marks">
                    <input
                      id="poster-crop-marks"
                      name="cropMarks"
                      type="checkbox"
                      checked={cropMarks}
                      onChange={(e) => setCropMarks(e.target.checked)}
                    />
                    <span>Crop marks</span>
                  </label>
                  <label className="props-check" htmlFor="poster-page-labels">
                    <input
                      id="poster-page-labels"
                      name="pageLabels"
                      type="checkbox"
                      checked={pageLabels}
                      onChange={(e) => setPageLabels(e.target.checked)}
                    />
                    <span>Labels</span>
                  </label>
                  <label className="props-check" htmlFor="poster-include-index">
                    <input
                      id="poster-include-index"
                      name="includeIndex"
                      type="checkbox"
                      checked={includeIndex}
                      onChange={(e) => setIncludeIndex(e.target.checked)}
                    />
                    <span>Index</span>
                  </label>
                </div>
              </fieldset>
            </>
          )}

          <fieldset className="props-group">
            <legend className="props-legend">Text</legend>
            <div className="poster-inputs">
              <input
                id="poster-title-input"
                name="posterTitle"
                type="text"
                className="poster-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                maxLength={80}
                aria-label="Poster title"
              />
              <input
                id="poster-subtitle-input"
                name="posterSubtitle"
                type="text"
                className="poster-input"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Subtitle"
                maxLength={120}
                aria-label="Poster subtitle"
              />
            </div>
            <label className="props-check" htmlFor="poster-neatline" style={{ marginTop: 6 }}>
              <input
                id="poster-neatline"
                name="posterFrame"
                type="checkbox"
                checked={frame}
                onChange={(e) => setFrame(e.target.checked)}
              />
              <span>Neatline &amp; scale</span>
            </label>
          </fieldset>
        </div>

        <div className="poster-footer">
          <button
            type="button"
            className="btn btn-primary poster-action-btn"
            onClick={handleDownloadPdf}
            disabled={busy}
          >
            {busy
              ? 'Building…'
              : layoutMode === 'tiled'
                ? `PDF (${totalPdfPages}p)`
                : 'PDF'}
          </button>
          <button
            type="button"
            className="btn btn-secondary poster-action-btn"
            onClick={handleDownloadPng}
            disabled={busy}
          >
            PNG
          </button>
          <button
            type="button"
            className="btn btn-secondary poster-action-btn"
            onClick={onClose}
            disabled={busy}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
export default PosterStudioModal;
