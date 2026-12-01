import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { extractPptxPages } from './pptx-parser'
import { parseDocument } from './document-parser'
import { createImagePptx } from '../../../tests/support/pptx-fixture'

describe('PPTX image extraction', () => {
  it('extracts referenced images with slide locators', () => {
    const pages = extractPptxPages(createImagePptx('Native text', 2))
    expect(pages.map((page) => page.pageNumber)).toEqual([1, 2])
    expect(pages[0]).toEqual({
      pageNumber: 1,
      content: 'Native text',
      images: [{
        name: 'image1.png',
        data: new Uint8Array([1, 2, 3]),
        mimeType: 'image/png'
      }]
    })
  })

  it('follows presentation order and ignores external and unreferenced media', () => {
    const pages = extractPptxPages(Buffer.from(zipSync({
      'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId r:id="second"/><p:sldId r:id="first"/></p:sldIdLst></p:presentation>'),
      'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="first" Target="slides/slide1.xml"/><Relationship Id="second" Target="/ppt/slides/slide2.xml"/></Relationships>'),
      'ppt/slides/slide1.xml': strToU8('<p:sld><a:t>First</a:t><a:blip r:embed="external"/></p:sld>'),
      'ppt/slides/_rels/slide1.xml.rels': strToU8('<Relationships><Relationship Id="external" Target="https://example.invalid/image.png" TargetMode="External"/></Relationships>'),
      'ppt/slides/slide2.xml': strToU8('<p:sld><a:t>Second</a:t></p:sld>'),
      'ppt/media/unused.png': new Uint8Array([1])
    })))
    expect(pages.map(({ pageNumber, content, images }) => ({
      pageNumber, content, images
    }))).toEqual([
      { pageNumber: 1, content: 'Second', images: [] },
      { pageNumber: 2, content: 'First', images: [] }
    ])
  })

  it('joins text runs, keeps tables and reads speaker notes', async () => {
    const run = (text: string): string => `<a:r><a:t>${text}</a:t></a:r>`
    const buffer = Buffer.from(zipSync({
      'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId r:id="rId2"/></p:sldIdLst></p:presentation>'),
      'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="rId2" Target="slides/slide7.xml"/></Relationships>'),
      'ppt/slides/slide7.xml': strToU8(
        '<p:sld><p:cSld><p:spTree>' +
        `<p:sp><p:txBody><a:p>${run('销售')}${run('汇总')}<a:br/>${run('第二行')}</a:p><a:p>${run('A&amp;B')}</a:p></p:txBody></p:sp>` +
        '<p:graphicFrame><a:graphic><a:graphicData><a:tbl>' +
        `<a:tr><a:tc><a:txBody><a:p>${run('区域')}</a:p></a:txBody></a:tc><a:tc><a:txBody><a:p>${run('金额')}</a:p></a:txBody></a:tc></a:tr>` +
        `<a:tr><a:tc><a:txBody><a:p>${run('华东')}</a:p><a:p>${run('一区')}</a:p></a:txBody></a:tc><a:tc><a:txBody><a:p>${run('100')}</a:p></a:txBody></a:tc></a:tr>` +
        '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>' +
        '</p:spTree></p:cSld></p:sld>'
      ),
      'ppt/slides/_rels/slide7.xml.rels': strToU8(
        '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide3.xml"/></Relationships>'
      ),
      'ppt/notesSlides/notesSlide3.xml': strToU8(
        '<p:notes><p:cSld><p:spTree>' +
        '<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr></p:sp>' +
        `<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p>${run('讲到')}${run('这里')}</a:p><a:p>${run('停顿')}</a:p></p:txBody></p:sp>` +
        `<p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum" idx="5"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld type="slidenum"><a:t>1</a:t></a:fld></a:p></p:txBody></p:sp>` +
        '</p:spTree></p:cSld></p:notes>'
      )
    }))

    expect(extractPptxPages(buffer)).toEqual([{
      pageNumber: 1,
      content: '销售汇总\n第二行\nA&B\n区域\t金额\n华东 一区\t100',
      notes: '讲到这里\n停顿',
      images: []
    }])
    const parsed = await parseDocument('deck.pptx', buffer)
    expect(parsed.sections).toEqual([
      {
        locator: '幻灯片 1',
        content: '销售汇总\n第二行\nA&B\n区域\t金额\n华东 一区\t100',
        blockKind: 'slide'
      },
      { locator: '幻灯片 1 · 备注', content: '讲到这里\n停顿', blockKind: 'slide' }
    ])
  })
})
