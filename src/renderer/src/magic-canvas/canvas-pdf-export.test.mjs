// @vitest-environment node
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { invertMatrix, multiplyMatrix, utf16Hex, writeCanvasPdf } from './canvas-pdf-export.mjs';
import { isPressureStroke, pressureStrokePath } from './canvas-pressure-brush.mjs';

const PNG = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
));
const pdfjsRoot = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));

class NodeBinaryDataFactory {
  async fetch({ kind, filename }) {
    const folder = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }[kind];
    return new Uint8Array(await readFile(join(pdfjsRoot, folder, filename)));
  }
}

async function extractText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: Uint8Array.from(bytes),
    BinaryDataFactory: NodeBinaryDataFactory,
    useWorkerFetch: false,
    isEvalSupported: false
  });
  try {
    const document = await task.promise;
    const pages = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      pages.push({
        size: page.view.slice(2),
        text: content.items.map((item) => item.str).join('')
      });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

describe('canvas PDF export', () => {
  it('composes and inverts PDF matrices', () => {
    const matrix = [2, 0.5, -0.25, 3, 10, -4];
    const identity = multiplyMatrix(matrix, invertMatrix(matrix)).map((value) => Math.round(value * 1e9) / 1e9);
    expect(identity).toEqual([1, 0, 0, 1, 0, 0]);
    expect(utf16Hex('你a')).toBe('4F600061');
  });

  it('adds an invisible, searchable CJK text layer over rendered template pages', async () => {
    const renderImage = vi.fn(async () => PNG);
    const bytes = await writeCanvasPdf([{ width: 794, height: 1123 }], {
      readSource: vi.fn(),
      pdfTransform: vi.fn(),
      renderImage,
      textRuns: () => [{ matrix: [1, 0, 0, 1, 100, 120], fontSize: 16, width: 120, text: '会议纪要 Q3 review' }]
    });
    expect(renderImage).toHaveBeenCalledWith(0, true);
    const [page] = await extractText(bytes);
    expect(page.size.map(Math.round)).toEqual([596, 842]);
    expect(page.text.replace(/\s/g, '')).toContain('会议纪要Q3review');
  });

  it('keeps imported PDF pages as vector pages with their original text layer', async () => {
    const source = await PDFDocument.create();
    const sourcePage = source.addPage([595, 842]);
    sourcePage.drawText('Original layer', { x: 50, y: 760, size: 18, font: await source.embedFont(StandardFonts.Helvetica) });
    const sourceBytes = await source.save();
    const renderImage = vi.fn(async () => PNG);
    const bytes = await writeCanvasPdf([{ width: 794, height: 1123, pdf: { key: 'asset:a', pageNumber: 1 } }], {
      readSource: async () => sourceBytes,
      pdfTransform: async () => [595 / 794, 0, 0, -842 / 1123, 0, 842],
      renderImage,
      textRuns: () => [{ matrix: [1, 0, 0, 1, 80, 300], fontSize: 18, width: 72, text: '手写批注' }]
    });
    expect(renderImage).toHaveBeenCalledWith(0, false);
    const [page] = await extractText(bytes);
    expect(page.size).toEqual([595, 842]);
    expect(page.text).toContain('Original layer');
    expect(page.text).toContain('手写批注');
  });

  it('falls back to a rendered background when the source PDF cannot be copied', async () => {
    const renderImage = vi.fn(async () => PNG);
    const bytes = await writeCanvasPdf([{ width: 794, height: 1123, pdf: { key: 'asset:a', pageNumber: 1 } }], {
      readSource: async () => new Uint8Array([1, 2, 3]),
      pdfTransform: vi.fn(),
      renderImage,
      textRuns: () => []
    });
    expect(renderImage).toHaveBeenCalledWith(0, true);
    expect((await extractText(bytes))).toHaveLength(1);
  });
});

describe('pressure strokes', () => {
  function heightOf(path) {
    const ys = path.replace(/[MQZ]/g, ' ').trim().split(/\s+/).map(Number).filter((_, index) => index % 2 === 1);
    return Math.max(...ys) - Math.min(...ys);
  }

  it('widens the outline with pen pressure', () => {
    const line = (pressure) => Array.from({ length: 20 }, (_, index) => [index * 5, 50, pressure]);
    const light = pressureStrokePath(line(0.1), 8);
    const firm = pressureStrokePath(line(1), 8);
    expect(light).toMatch(/^M .* Z$/);
    expect(heightOf(firm)).toBeGreaterThan(heightOf(light) * 2);
    expect(pressureStrokePath([], 8)).toBe('');
  });

  it('recognizes filled pressure strokes', () => {
    expect(isPressureStroke({ canvasKind: 'pen', fill: '#000', stroke: null })).toBe(true);
    expect(isPressureStroke({ canvasKind: 'pen', fill: null, stroke: '#000' })).toBe(false);
    expect(isPressureStroke({ canvasKind: 'highlight', fill: '#000', stroke: null })).toBe(false);
  });
});
