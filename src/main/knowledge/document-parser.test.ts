import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  buildChunkContextPrefix,
  chunkDocumentAdvanced,
  formatSpreadsheetNumber,
  parseDocument
} from './document-parser'

function createPdfFixture(text: string): Buffer {
  const stream = `BT /F1 18 Tf 50 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ]
  let content = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(content))
    content += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xrefOffset = Buffer.byteLength(content)
  content += `xref\n0 ${objects.length + 1}\n`
  content += '0000000000 65535 f \n'
  content += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')
  content += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`
  content += `startxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(content)
}

describe('document parser', () => {
  it('parses text and creates overlapping bounded chunks', async () => {
    const parsed = await parseDocument(
      'notes.md',
      Buffer.from(`# GoodBuddy\n\n${'知识内容。'.repeat(500)}`)
    )
    const chunks = chunkDocumentAdvanced(parsed, {
      version: 1,
      mode: 'fixed',
      targetCharacters: 500,
      overlapCharacters: 50,
      parentCharacters: 4_800,
      childCharacters: 900,
      contextualIndexingEnabled: false
    })

    expect(parsed.title).toBe('notes')
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((chunk) => chunk.content.length <= 501)).toBe(true)
    expect(chunks[0]?.locator).toBe('全文')
  })

  it('removes scripts when parsing HTML', async () => {
    const parsed = await parseDocument(
      'page.html',
      Buffer.from(
        '<main><h1>安全标题</h1><p>网页正文</p></main><script>恶意脚本</script>'
      )
    )

    expect(parsed.content).toContain('安全标题')
    expect(parsed.content).toContain('网页正文')
    expect(parsed.content).not.toContain('恶意脚本')
  })

  it('extracts text from DOCX, XLSX and PPTX archives', async () => {
    const fixtures = [
      {
        name: 'sample.docx',
        path: 'word/document.xml',
        xml: '<w:document><w:p><w:t>文档正文</w:t></w:p></w:document>'
      },
      {
        name: 'sample.xlsx',
        path: 'xl/sharedStrings.xml',
        xml: '<sst><si><t>表格内容</t></si></sst>'
      },
      {
        name: 'sample.pptx',
        path: 'ppt/slides/slide1.xml',
        xml: '<p:sld><a:p><a:t>幻灯片内容</a:t></a:p></p:sld>'
      }
    ]

    for (const fixture of fixtures) {
      const archive = zipSync({
        [fixture.path]: strToU8(fixture.xml)
      })
      const parsed = await parseDocument(
        fixture.name,
        Buffer.from(archive)
      )
      expect(parsed.content).toContain(
        fixture.name.endsWith('.docx')
          ? '文档正文'
          : fixture.name.endsWith('.xlsx')
            ? '表格内容'
            : '幻灯片内容'
      )
    }
  })

  it('keeps DOCX body text when a paragraph anchors a text box', async () => {
    const xml =
      '<w:document xmlns:w="w" xmlns:mc="mc" xmlns:wp="wp"><w:body>' +
      '<w:p><w:r><w:t>第一章 项目背景</w:t></w:r>' +
      '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>' +
      '<wp:anchor><wp:positionH><wp:posOffset>127000</wp:posOffset></wp:positionH>' +
      '<wp:positionV><wp:posOffset>4165600</wp:posOffset></wp:positionV>' +
      '<wps:txbx><w:txbxContent><w:p><w:r><w:t>文本框内容</w:t></w:r></w:p>' +
      '</w:txbxContent></wps:txbx></wp:anchor></w:drawing></mc:Choice>' +
      '<mc:Fallback><w:pict><v:textbox><w:txbxContent><w:p><w:r><w:t>文本框内容</w:t>' +
      '</w:r></w:p></w:txbxContent></v:textbox></w:pict></mc:Fallback>' +
      '</mc:AlternateContent></w:r><w:r><w:t xml:space="preserve"> 续写</w:t></w:r></w:p>' +
      '<w:p><w:r><w:instrText> TOC \\o "1-3" </w:instrText></w:r>' +
      '<w:r><w:t>A&amp;B</w:t><w:tab/><w:t>C</w:t></w:r></w:p>' +
      '</w:body></w:document>'
    const parsed = await parseDocument(
      'textbox.docx',
      Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }))
    )

    expect(parsed.sections).toEqual([
      {
        locator: '正文 · 段落 1-2',
        content: '第一章 项目背景\n文本框内容\n续写\nA&B\tC',
        blockKind: 'text'
      }
    ])
    expect(parsed.content).not.toContain('127000')
    expect(parsed.content).not.toContain('TOC')
    expect(parsed.content.match(/文本框内容/g)).toHaveLength(1)
  })

  it('recognizes DOCX tables after self-closing empty paragraphs', async () => {
    const xml =
      '<w:document><w:body>' +
      '<w:p><w:r><w:t>前言</w:t></w:r></w:p>' +
      '<w:p w:rsidR="00A1"/>' +
      '<w:tbl><w:tblPr/><w:tr><w:tc><w:p><w:r><w:t>负责人</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>产品</w:t></w:r></w:p><w:p><w:r><w:t>团队</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:p/></w:tc><w:tc><w:tbl><w:tr><w:tc><w:p><w:r><w:t>嵌套</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>表格</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr></w:tbl>' +
      '<w:p/><w:p><w:r><w:t>结尾</w:t></w:r></w:p>' +
      '<w:sectPr/></w:body></w:document>'
    const parsed = await parseDocument(
      'table.docx',
      Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }))
    )

    expect(parsed.sections).toEqual([
      { locator: '正文 · 段落 1', content: '前言', blockKind: 'text' },
      {
        locator: '正文 · 表格 1',
        content: '负责人\t产品 团队\n\t嵌套 表格',
        blockKind: 'table'
      },
      { locator: '正文 · 段落 4', content: '结尾', blockKind: 'text' }
    ])
  })

  it('labels XLSX worksheets with workbook names and order', async () => {
    const archive = zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook xmlns:r="r"><sheets>' +
        '<sheet name="汇总 &amp; 说明" sheetId="2" r:id="rId2"/>' +
        '<sheet name="明细" sheetId="1" r:id="rId1"/>' +
        '</sheets></workbook>'
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships>' +
        '<Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/>' +
        '</Relationships>'
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData><row><c t="inlineStr"><is><t>明细行</t></is></c></row></sheetData></worksheet>'
      ),
      'xl/worksheets/sheet2.xml': strToU8(
        '<worksheet><sheetData><row><c t="inlineStr"><is><t>汇总行</t></is></c></row></sheetData></worksheet>'
      )
    })
    const parsed = await parseDocument('book.xlsx', Buffer.from(archive))

    expect(parsed.sections.map((section) => section.locator)).toEqual([
      '工作表 1 · 汇总 & 说明',
      '工作表 2 · 明细'
    ])
    expect(parsed.sections[0]?.content).toBe('汇总行')
  })

  it('formats XLSX numbers, dates and aligns sparse cells by column', async () => {
    const archive = zipSync({
      'xl/workbook.xml': strToU8('<workbook><workbookPr date1904="false"/></workbook>'),
      'xl/styles.xml': strToU8(
        '<styleSheet><numFmts><numFmt numFmtId="176" formatCode="yyyy\\-mm\\-dd"/>' +
        '<numFmt numFmtId="177" formatCode="&quot;¥&quot;#,##0.00;[Red]\\-&quot;¥&quot;#,##0.00"/></numFmts>' +
        '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="176"/><xf numFmtId="4"/>' +
        '<xf numFmtId="177"/><xf numFmtId="10"/></cellXfs></styleSheet>'
      ),
      'xl/sharedStrings.xml': strToU8(
        '<sst><si><t>合计</t></si>' +
        '<si><r><t>销售</t></r><r><rPr><b/></rPr><t>汇总</t></r><rPh><t>ハンバイ</t></rPh></si></sst>'
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>1</v></c><c r="B1" s="1"/><c r="C1" s="1"/></row>' +
        '<row r="2"><c r="A2" s="1"><v>46053</v></c><c r="B2" s="2"><v>1234.5</v></c>' +
        '<c r="C2" s="3"><v>-2000</v></c><c r="D2" s="4"><v>0.125</v></c></row>' +
        '<row r="3"/>' +
        '<row r="4"><c r="A4" t="s"><v>0</v></c><c r="C4" s="2"><v>3234.5</v></c>' +
        '<c r="D4" t="b"><v>1</v></c><c r="E4"><v>0.30000000000000004</v></c></row>' +
        '</sheetData></worksheet>'
      )
    })
    const parsed = await parseDocument('format.xlsx', Buffer.from(archive))

    expect(parsed.sections[0]?.content).toBe(
      '销售汇总\n' +
      '2026-01-31\t1,234.50\t-¥2,000.00\t12.50%\n' +
      '合计\t\t3,234.50\tTRUE\t0.3'
    )
  })

  it('formats spreadsheet number codes', () => {
    expect(formatSpreadsheetNumber('46053.5', 'yyyy/m/d h:mm')).toBe('2026-01-31 12:00')
    expect(formatSpreadsheetNumber('0.75', 'h:mm:ss')).toBe('18:00:00')
    expect(formatSpreadsheetNumber('1.5', '[h]:mm')).toBe('36:00')
    expect(formatSpreadsheetNumber('46053', 'yyyy"年"m"月"d"日"')).toBe('2026-01-31')
    expect(formatSpreadsheetNumber('0', '_-* #,##0.00_-;\\-* #,##0.00_-;_-* "-"??_-;_-@_-')).toBe('-')
    expect(formatSpreadsheetNumber('-1234', '#,##0;(#,##0)')).toBe('(1,234)')
    expect(formatSpreadsheetNumber('1234567', '#,##0,"K"')).toBe('1,235K')
    expect(formatSpreadsheetNumber('3.5', '0.0 "days"')).toBe('3.5 days')
    expect(formatSpreadsheetNumber('12345', '0.00E+00')).toBe('12345')
    expect(formatSpreadsheetNumber('1', '[$-409]yyyy-mm-dd', true)).toBe('1904-01-02')
    expect(formatSpreadsheetNumber('abc', '0.00')).toBe('abc')
  })

  it('extracts DOCX headers, footers, notes and comments', async () => {
    const run = (text: string): string => `<w:r><w:t>${text}</w:t></w:r>`
    const archive = zipSync({
      'word/document.xml': strToU8(
        '<w:document><w:body><w:p>' +
        run('正文引用') +
        '<w:r><w:footnoteReference w:id="2"/></w:r>' +
        run('再引用') +
        '<w:r><w:endnoteReference w:id="5"/></w:r></w:p></w:body></w:document>'
      ),
      'word/header1.xml': strToU8(`<w:hdr><w:p>${run('公司机密')}</w:p></w:hdr>`),
      'word/header2.xml': strToU8(`<w:hdr><w:p>${run('公司机密')}</w:p></w:hdr>`),
      'word/footer1.xml': strToU8(
        `<w:ftr><w:p>${run('第 ')}<w:r><w:instrText>PAGE</w:instrText></w:r>${run(' 页')}</w:p></w:ftr>`
      ),
      'word/footnotes.xml': strToU8(
        '<w:footnotes><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
        '<w:footnote w:type="continuationSeparator" w:id="1"><w:p/></w:footnote>' +
        `<w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r>${run(' 脚注说明')}</w:p></w:footnote></w:footnotes>`
      ),
      'word/endnotes.xml': strToU8(
        `<w:endnotes><w:endnote w:id="5"><w:p>${run('尾注说明')}</w:p></w:endnote></w:endnotes>`
      ),
      'word/comments.xml': strToU8(
        `<w:comments><w:comment w:id="0" w:author="张三"><w:p>${run('请核对')}</w:p></w:comment></w:comments>`
      )
    })
    const parsed = await parseDocument('notes.docx', Buffer.from(archive))

    expect(parsed.sections).toEqual([
      {
        locator: '正文 · 段落 1',
        content: '正文引用[1]再引用[尾注 1]',
        blockKind: 'text'
      },
      { locator: '页眉', content: '公司机密', blockKind: 'text' },
      { locator: '页脚', content: '第 页', blockKind: 'text' },
      { locator: '脚注', content: '[1] 脚注说明', blockKind: 'text' },
      { locator: '尾注', content: '[尾注 1] 尾注说明', blockKind: 'text' },
      { locator: '批注', content: '张三：请核对', blockKind: 'text' }
    ])
  })

  it('repeats single-column vertical merges but not title merges', async () => {
    const cell = (reference: string, text?: string): string =>
      text === undefined
        ? `<c r="${reference}"/>`
        : `<c r="${reference}" t="inlineStr"><is><t>${text}</t></is></c>`
    const archive = zipSync({
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData>' +
        `<row r="1">${cell('A1', '标题')}${cell('B1')}${cell('C1')}</row>` +
        `<row r="2">${cell('A2', '华东')}${cell('B2', '上海')}${cell('C2', '10')}</row>` +
        `<row r="3">${cell('A3')}${cell('B3', '杭州')}${cell('C3', '20')}</row>` +
        `<row r="4">${cell('B4', '南京')}${cell('C4', '30')}</row>` +
        '</sheetData><mergeCells count="2"><mergeCell ref="A1:C1"/><mergeCell ref="A2:A4"/></mergeCells></worksheet>'
      )
    })
    const parsed = await parseDocument('merge.xlsx', Buffer.from(archive))

    expect(parsed.sections[0]?.content).toBe(
      '标题\n华东\t上海\t10\n华东\t杭州\t20\n华东\t南京\t30'
    )
  })

  it('extracts page text and locators from PDF files', async () => {
    const parsed = await parseDocument(
      'sample.pdf',
      createPdfFixture('PDF body text')
    )

    expect(parsed.content).toContain('PDF body text')
    expect(parsed.sections).toEqual([
      {
        locator: '第 1 页',
        content: 'PDF body text',
        pageNumber: 1,
        blockKind: 'text'
      }
    ])
    expect(parsed.pageCount).toBe(1)
  })

  it('rejects unsupported or oversized content', async () => {
    await expect(
      parseDocument('archive.zip', Buffer.from('not supported'))
    ).rejects.toThrow('不支持')
    await expect(
      parseDocument('large.txt', Buffer.alloc(20 * 1024 * 1024 + 1))
    ).rejects.toThrow('20MB')
    const expandedArchive = zipSync({
      'word/document.xml': new Uint8Array(11 * 1024 * 1024)
    })
    await expect(
      parseDocument('expanded.docx', Buffer.from(expandedArchive))
    ).rejects.toThrow('损坏')
    await expect(
      parseDocument('invalid.txt', Buffer.from([0xc3, 0x28]))
    ).rejects.toThrow('UTF-8')
  })

  it('keeps extracted sections consistent with the document character limit', async () => {
    const parsed = await parseDocument(
      'large.txt',
      Buffer.from('x'.repeat(5_000_100))
    )

    expect(parsed.content).toHaveLength(5_000_000)
    expect(parsed.sections).toEqual([
      {
        locator: '全文',
        content: parsed.content
      }
    ])
    expect(parsed.warnings).toEqual([
      '文档提取文本超过 5,000,000 字符，已截断'
    ])
  })

  it('rejects chunk output that exceeds the database limit', () => {
    expect(() =>
      chunkDocumentAdvanced(
        {
          title: 'Too many chunks',
          sourceFormat: '.txt',
          content: '',
          sections: Array.from({ length: 10_001 }, (_, index) => ({
            locator: `section-${index}`,
            content: 'content'
          })),
          warnings: []
        },
        {
          version: 1,
          mode: 'fixed',
          targetCharacters: 400,
          overlapCharacters: 0,
          parentCharacters: 1_600,
          childCharacters: 300,
          contextualIndexingEnabled: false
        }
      )
    ).toThrow('超过 10,000 个分区')
  })

  it('preserves headings and creates recall-only children with parent context', () => {
    const chunks = chunkDocumentAdvanced(
      {
        title: 'Guide',
        sourceFormat: '.md',
        content: '# 安装\n' + '安装步骤和配置说明。'.repeat(250),
        sections: [
          {
            locator: '全文',
            content: '# 安装\n' + '安装步骤和配置说明。'.repeat(250)
          }
        ],
        warnings: []
      },
      {
        version: 1,
        mode: 'parent-child',
        targetCharacters: 1_600,
        overlapCharacters: 100,
        parentCharacters: 1_600,
        childCharacters: 400,
        contextualIndexingEnabled: false
      }
    )
    const parents = chunks.filter((chunk) => chunk.role === 'parent')
    const children = chunks.filter((chunk) => chunk.role === 'child')
    expect(parents.length).toBeGreaterThan(0)
    expect(children.length).toBeGreaterThan(parents.length)
    expect(children.every((chunk) => chunk.heading === '安装')).toBe(true)
    expect(
      children.every((chunk) =>
        parents.some((parent) => parent.position === chunk.parentPosition)
      )
    ).toBe(true)
  })

  it('tracks nested Markdown heading paths and resets deeper levels', () => {
    const chunks = chunkDocumentAdvanced(
      {
        title: 'Guide',
        sourceFormat: '.md',
        content: '# A\none\n## B\ntwo\n### C\nthree\n## D\nfour\n# E\nfive',
        sections: [
          {
            locator: '全文',
            content:
              '# A\none\n## B\ntwo\n### C\nthree\n## D\nfour\n# E\nfive'
          }
        ],
        warnings: []
      },
      {
        version: 1,
        mode: 'structure',
        targetCharacters: 500,
        overlapCharacters: 0,
        parentCharacters: 1_000,
        childCharacters: 300,
        contextualIndexingEnabled: false
      }
    )

    expect(chunks.map((chunk) => chunk.headingPath)).toEqual([
      ['A'],
      ['A', 'B'],
      ['A', 'B', 'C'],
      ['A', 'D'],
      ['E']
    ])
    expect(chunks.map((chunk) => chunk.heading)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E'
    ])
    expect(chunks[1]?.content).toBe('## B\ntwo')
  })

  it('propagates page and table metadata without crossing section boundaries', () => {
    const chunks = chunkDocumentAdvanced(
      {
        title: 'Workbook',
        sourceFormat: '.xlsx',
        content: '第一页\n\n表格行',
        sections: [
          {
            locator: '第 1 页',
            content: '第一页',
            pageNumber: 1,
            blockKind: 'text'
          },
          {
            locator: '工作表 1',
            content: '表格行'.repeat(200),
            blockKind: 'table'
          }
        ],
        warnings: []
      },
      {
        version: 1,
        mode: 'parent-child',
        targetCharacters: 300,
        overlapCharacters: 20,
        parentCharacters: 300,
        childCharacters: 100,
        contextualIndexingEnabled: false
      }
    )

    expect(
      chunks
        .filter((chunk) => chunk.locator === '第 1 页')
        .every(
          (chunk) =>
            chunk.pageNumber === 1 && chunk.blockKind === 'text'
        )
    ).toBe(true)
    expect(
      chunks
        .filter((chunk) => chunk.locator === '工作表 1')
        .every(
          (chunk) =>
            chunk.pageNumber === undefined && chunk.blockKind === 'table'
        )
    ).toBe(true)
    expect(
      chunks.every((chunk) =>
        chunk.locator === '第 1 页'
          ? chunk.content.includes('第一页')
          : !chunk.content.includes('第一页')
      )
    ).toBe(true)
  })

  it('builds deterministic bounded context without changing citation content', () => {
    const chunk = {
      position: 0,
      locator: ' 第 2 页 \n 附录 ',
      content: '## API\n原始引用内容',
      headingPath: [' 指南 ', 'API'],
      pageNumber: 2,
      blockKind: 'table' as const
    }
    const originalContent = chunk.content
    const first = buildChunkContextPrefix(' GoodBuddy \n 手册 ', chunk)
    const second = buildChunkContextPrefix(' GoodBuddy \n 手册 ', chunk)

    expect(first).toBe(second)
    expect(first).toBe(
      '[context title="GoodBuddy 手册" heading="指南 > API" page="2" locator="第 2 页 附录" block="table"]\n'
    )
    expect(first.length).toBeLessThanOrEqual(512)
    expect(chunk.content).toBe(originalContent)
    expect(first).not.toContain(originalContent)
  })
})
