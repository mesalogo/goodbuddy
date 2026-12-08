/* global DOMException */
// Builds the exported canvas PDF with pdf-lib so that imported PDF pages stay
// vector (keeping their original text layer) and user text gets an invisible,
// searchable text layer on top of the rendered ink.

const PX_TO_PT = 72 / 96;

/** Returns the matrix for outer(inner(point)) in PDF [a b c d e f] form. */
export function multiplyMatrix(outer, inner) {
  const [a1, b1, c1, d1, e1, f1] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1
  ];
}

export function invertMatrix([a, b, c, d, e, f]) {
  const determinant = a * d - b * c;
  if (!determinant) throw new Error('PDF 页面坐标无效');
  return [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant
  ];
}

/** UTF-16BE hex for the UniGB-UTF16-H CMap; one glyph per code point. */
export function utf16Hex(text) {
  let hex = '';
  for (let index = 0; index < text.length; index += 1) {
    hex += text.charCodeAt(index).toString(16).padStart(4, '0');
  }
  return hex.toUpperCase();
}

function cleanText(value) {
  // eslint-disable-next-line no-control-regex
  return String(value || '').replace(/[\u0000-\u001f\u007f\uFEFF]/g, ' ');
}

function finiteMatrix(matrix) {
  return Array.isArray(matrix) && matrix.length === 6 && matrix.every(Number.isFinite);
}

function createTextFont(context, { PDFString }) {
  // Non-embedded Adobe CJK font: viewers substitute it, and since the text is
  // drawn invisibly only its Unicode mapping (search, copy) matters.
  const descriptor = context.register(context.obj({
    Type: 'FontDescriptor',
    FontName: 'STSong-Light',
    Flags: 6,
    FontBBox: [-25, -254, 1000, 880],
    ItalicAngle: 0,
    Ascent: 880,
    Descent: -120,
    CapHeight: 880,
    StemV: 93
  }));
  const cidFont = context.register(context.obj({
    Type: 'Font',
    Subtype: 'CIDFontType0',
    BaseFont: 'STSong-Light',
    CIDSystemInfo: context.obj({
      Registry: PDFString.of('Adobe'),
      Ordering: PDFString.of('GB1'),
      Supplement: 5
    }),
    FontDescriptor: descriptor,
    DW: 1000
  }));
  return context.register(context.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: 'STSong-Light-UniGB-UTF16-H',
    Encoding: 'UniGB-UTF16-H',
    DescendantFonts: [cidFont]
  }));
}

/**
 * @param {Array<{width:number,height:number,pdf?:{key:string,pageNumber:number}}>} pages
 * @param {{
 *   readSource(key: string): Promise<Uint8Array>,
 *   pdfTransform(index: number): Promise<number[]>,
 *   renderImage(index: number, withBackground: boolean): Promise<Uint8Array|null>,
 *   textRuns(index: number): Array<{matrix:number[],fontSize:number,width:number,text:string}>,
 *   isCancelled?(): boolean
 * }} hooks
 */
export async function writeCanvasPdf(pages, hooks) {
  const lib = await import('pdf-lib');
  const {
    PDFDocument, PDFHexString, TextRenderingMode,
    pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject,
    beginText, endText, setFontAndSize, setTextRenderingMode, setTextMatrix,
    setCharacterSqueeze, showText
  } = lib;
  const checkCancelled = () => {
    if (hooks.isCancelled?.()) throw new DOMException('Destroyed', 'AbortError');
  };
  const output = await PDFDocument.create();
  const context = output.context;
  let fontRef = null;

  // Copy all pages of one source in a single call so shared fonts and images are copied once.
  const copied = new Map();
  const bySource = new Map();
  pages.forEach((page, index) => {
    if (!page.pdf) return;
    const list = bySource.get(page.pdf.key) || [];
    list.push(index);
    bySource.set(page.pdf.key, list);
  });
  for (const [key, indexes] of bySource) {
    checkCancelled();
    try {
      const source = await PDFDocument.load(await hooks.readSource(key), { updateMetadata: false });
      const pageCount = source.getPageCount();
      const valid = indexes.filter((index) => pages[index].pdf.pageNumber <= pageCount);
      const copies = await output.copyPages(source, valid.map((index) => pages[index].pdf.pageNumber - 1));
      valid.forEach((index, position) => copied.set(index, copies[position]));
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      // Encrypted or malformed sources fall back to a rendered background.
    }
  }

  for (let index = 0; index < pages.length; index += 1) {
    checkCancelled();
    const page = pages[index];
    let pdfPage = copied.get(index) || null;
    let base;
    if (pdfPage) {
      try {
        base = await hooks.pdfTransform(index);
        if (!finiteMatrix(base)) throw new Error('invalid transform');
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        pdfPage = null;
      }
    }
    const vector = Boolean(pdfPage);
    if (vector) {
      output.addPage(pdfPage);
      // Isolate the original content so its graphics state cannot move our overlay.
      const start = pdfPage.createContentStream(pushGraphicsState());
      const end = pdfPage.createContentStream(popGraphicsState());
      pdfPage.node.wrapContentStreams(context.register(start), context.register(end));
    } else {
      pdfPage = output.addPage([page.width * PX_TO_PT, page.height * PX_TO_PT]);
      base = [PX_TO_PT, 0, 0, -PX_TO_PT, 0, page.height * PX_TO_PT];
    }

    const operators = [pushGraphicsState(), concatTransformationMatrix(...base)];
    // Vector pages only need the transparent ink layer; others include their background.
    const png = await hooks.renderImage(index, !vector);
    checkCancelled();
    if (png) {
      const image = await output.embedPng(png);
      const name = pdfPage.node.newXObject('Im', image.ref);
      operators.push(
        pushGraphicsState(),
        concatTransformationMatrix(page.width, 0, 0, -page.height, 0, page.height),
        drawObject(name),
        popGraphicsState()
      );
    }

    const runs = (hooks.textRuns(index) || []).filter((run) => (
      finiteMatrix(run?.matrix) && Number(run.fontSize) > 0 && Number(run.width) > 0 && cleanText(run.text).trim()
    ));
    if (runs.length) {
      fontRef ||= createTextFont(context, lib);
      const fontName = pdfPage.node.newFontDictionary('F', fontRef);
      operators.push(beginText(), setTextRenderingMode(TextRenderingMode.Invisible));
      for (const run of runs) {
        const text = cleanText(run.text);
        const glyphs = Array.from(text).length;
        const [a, b, c, d, e, f] = run.matrix;
        const squeeze = Math.min(1000, Math.max(1, (100 * run.width) / (glyphs * run.fontSize)));
        // Flip glyph space back up: the page coordinates used here grow downward.
        operators.push(
          setFontAndSize(fontName, run.fontSize),
          setCharacterSqueeze(squeeze),
          setTextMatrix(a, b, -c, -d, e, f),
          showText(PDFHexString.of(utf16Hex(text)))
        );
      }
      operators.push(endText());
    }
    operators.push(popGraphicsState());
    pdfPage.pushOperators(...operators);
  }
  checkCancelled();
  return output.save();
}
