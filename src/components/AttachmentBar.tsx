import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FileText,
  Film,
  Image as ImageIcon,
  Paperclip,
  PenTool,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { formatBytesCompact } from '../lib/mediaAnalyzer';
import type { DocumentAttachment, ImageAttachment, VideoAttachment } from '../types/ai';

interface AttachmentBarProps {
  busy?: boolean;
  onPickImages: () => void;
  onTakePhoto: () => void;
  onPickVideo: () => void;
  onPickDocs: () => void;
}

export function AttachmentTriggerMenu({
  busy,
  onPickImages,
  onTakePhoto,
  onPickVideo,
  onPickDocs,
}: AttachmentBarProps) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <button
        type="button"
        className={`cx-mic-btn ${open ? 'speaking' : ''}`}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        title="Attach Photos, Screenshots, Videos, or Files"
        aria-label="+ Attach media"
        style={{ width: 'auto', padding: '0 8px', gap: 4, fontSize: 11.5, fontWeight: 600 }}
      >
        <Paperclip size={15} />
        <span>+ Attach</span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            bottom: 42,
            left: 0,
            zIndex: 40,
            minWidth: 210,
            padding: 6,
            borderRadius: 12,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 12px 28px rgba(0,0,0,0.55)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <button
            type="button"
            className="cx-secondary-btn"
            style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 12 }}
            onClick={() => {
              setOpen(false);
              onPickImages();
            }}
          >
            <ImageIcon size={14} color="#38bdf8" /> Photos &amp; Screenshots
          </button>
          <button
            type="button"
            className="cx-secondary-btn"
            style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 12 }}
            onClick={() => {
              setOpen(false);
              onTakePhoto();
            }}
          >
            <Camera size={14} color="#34d399" /> Take Camera Photo
          </button>
          <button
            type="button"
            className="cx-secondary-btn"
            style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 12 }}
            onClick={() => {
              setOpen(false);
              onPickVideo();
            }}
          >
            <Film size={14} color="#f472b6" /> Video / Screen Recording
          </button>
          <button
            type="button"
            className="cx-secondary-btn"
            style={{ justifyContent: 'flex-start', padding: '7px 10px', fontSize: 12 }}
            onClick={() => {
              setOpen(false);
              onPickDocs();
            }}
          >
            <FileText size={14} color="#fbbf24" /> Files (.pdf, .txt, .json, .apk, .zip)
          </button>
        </div>
      )}
    </div>
  );
}

interface AttachmentPreviewStripProps {
  images: ImageAttachment[];
  videos: VideoAttachment[];
  docs: DocumentAttachment[];
  onRemoveImage: (id: string) => void;
  onAnnotateImage: (img: ImageAttachment) => void;
  onRemoveVideo: (id: string) => void;
  onRemoveDoc: (id: string) => void;
}

export function AttachmentPreviewStrip({
  images,
  videos,
  docs,
  onRemoveImage,
  onAnnotateImage,
  onRemoveVideo,
  onRemoveDoc,
}: AttachmentPreviewStripProps) {
  if (images.length === 0 && videos.length === 0 && docs.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, padding: '2px 0' }}>
      {images.map((img) => (
        <div
          key={img.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 6px',
            borderRadius: 10,
            background: 'rgba(56, 189, 248, 0.08)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            fontSize: 11,
          }}
        >
          <img
            src={img.dataUrl}
            alt={img.name}
            style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover' }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 110 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
              {img.name}
            </span>
            <span className="cx-mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
              {img.annotated ? 'Marked ✓' : formatBytesCompact(img.sizeBytes || img.base64.length * 0.75)}
            </span>
          </div>
          <button
            type="button"
            className="cx-copy-btn"
            onClick={() => onAnnotateImage(img)}
            title="Mark / Circle Area on screenshot"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10 }}
          >
            <PenTool size={10} /> Mark
          </button>
          <button
            type="button"
            className="cx-copy-btn"
            onClick={() => onRemoveImage(img.id)}
            aria-label={`Remove ${img.name}`}
          >
            <X size={11} />
          </button>
        </div>
      ))}

      {videos.map((vid) => (
        <div
          key={vid.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 8px',
            borderRadius: 10,
            background: 'rgba(244, 114, 182, 0.1)',
            border: '1px solid rgba(244, 114, 182, 0.35)',
            fontSize: 11,
          }}
        >
          {vid.frames[0] ? (
            <img
              src={vid.frames[0].dataUrl}
              alt={vid.name}
              style={{ width: 36, height: 28, borderRadius: 6, objectFit: 'cover' }}
            />
          ) : (
            <Film size={16} color="#f472b6" />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 140 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
              {vid.name}
            </span>
            <span className="cx-mono" style={{ fontSize: 10, color: '#f9a8d4' }}>
              {vid.frames.length} frames • {vid.durationSec}s • {formatBytesCompact(vid.sizeBytes)}
            </span>
          </div>
          <button
            type="button"
            className="cx-copy-btn"
            onClick={() => onRemoveVideo(vid.id)}
            aria-label={`Remove ${vid.name}`}
          >
            <X size={11} />
          </button>
        </div>
      ))}

      {docs.map((doc) => (
        <div
          key={doc.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 8px',
            borderRadius: 10,
            background: 'rgba(251, 191, 36, 0.09)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            fontSize: 11,
          }}
        >
          <FileText size={14} color="#fbbf24" />
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 140 }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
              {doc.name}
            </span>
            <span className="cx-mono" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
              {doc.isArchive ? 'Archive Blueprint' : formatBytesCompact(doc.sizeBytes)}
            </span>
          </div>
          <button
            type="button"
            className="cx-copy-btn"
            onClick={() => onRemoveDoc(doc.id)}
            aria-label={`Remove ${doc.name}`}
          >
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}

interface AnnotateScreenshotModalProps {
  image: ImageAttachment | null;
  onClose: () => void;
  onSaveAnnotated: (updated: ImageAttachment) => void;
}

export function AnnotateScreenshotModal({
  image,
  onClose,
  onSaveAnnotated,
}: AnnotateScreenshotModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [brushColor, setBrushColor] = useState<'#ef4444' | '#38bdf8' | '#facc15'>('#ef4444');
  const [drawing, setDrawing] = useState(false);

  const drawBaseImage = () => {
    if (!image || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const imgEl = new Image();
    imgEl.onload = () => {
      const maxW = 540;
      const scale = Math.min(1, maxW / imgEl.width);
      canvas.width = Math.max(240, Math.round(imgEl.width * scale));
      canvas.height = Math.max(180, Math.round(imgEl.height * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
    };
    imgEl.src = image.dataUrl;
  };

  useEffect(() => {
    drawBaseImage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image?.id]);

  if (!image) return null;

  const getCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startStroke = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(clientX, clientY);
    ctx.strokeStyle = brushColor;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
  };

  const moveStroke = (clientX: number, clientY: number) => {
    if (!drawing) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(clientX, clientY);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleSave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
    onSaveAnnotated({
      ...image,
      dataUrl,
      base64,
      mimeType: 'image/png',
      annotated: true,
    });
  };

  return (
    <div className="cx-center-backdrop" onClick={onClose}>
      <div className="cx-theme-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <PenTool size={16} color="#ef4444" /> Mark / Circle Area on Screenshot
          </div>
          <button type="button" className="cx-icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Ink:</span>
            {(['#ef4444', '#38bdf8', '#facc15'] as const).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => setBrushColor(color)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: color,
                  border: brushColor === color ? '2px solid #ffffff' : '1px solid transparent',
                  cursor: 'pointer',
                }}
              />
            ))}
            <button
              type="button"
              className="cx-copy-btn"
              style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={drawBaseImage}
            >
              <RotateCcw size={12} /> Clear Marks
            </button>
          </div>

          <div
            style={{
              background: '#05070c',
              border: '1px solid var(--border-subtle)',
              borderRadius: 10,
              overflow: 'hidden',
              display: 'flex',
              justifyContent: 'center',
              touchAction: 'none',
            }}
          >
            <canvas
              ref={canvasRef}
              style={{ maxWidth: '100%', maxHeight: 380, cursor: 'crosshair' }}
              onMouseDown={(e) => startStroke(e.clientX, e.clientY)}
              onMouseMove={(e) => moveStroke(e.clientX, e.clientY)}
              onMouseUp={() => setDrawing(false)}
              onMouseLeave={() => setDrawing(false)}
              onTouchStart={(e) => {
                if (e.touches[0]) startStroke(e.touches[0].clientX, e.touches[0].clientY);
              }}
              onTouchMove={(e) => {
                if (e.touches[0]) moveStroke(e.touches[0].clientX, e.touches[0].clientY);
              }}
              onTouchEnd={() => setDrawing(false)}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="cx-secondary-btn" onClick={onClose}>
              <Trash2 size={13} /> Cancel
            </button>
            <button type="button" className="cx-primary-btn" onClick={handleSave}>
              <Check size={14} /> Save Marked Screenshot
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
