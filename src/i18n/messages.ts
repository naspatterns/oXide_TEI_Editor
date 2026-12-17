/**
 * THE message table (v0.8.0, plan R6 item 3): every translated user-facing
 * string, keyed, in every locale. English is the default; Korean is complete
 * for every key. `ko` is typed against `en`, so a key missing in one locale
 * is a compile error (and tests/i18n.test.ts checks the shapes at runtime).
 *
 * Messages are plain strings or functions of their parameters (no markup:
 * they are rendered as text). Read them through `t()` / `useT()` in
 * i18n.ts. The rest of the UI is still English-only; a full translation adds
 * its keys here.
 *
 * The problem report (utils/problemReport.ts) stays English on purpose: it is
 * read by the maintainer.
 */

const ROMA_EN =
  'Use a .rng file downloaded from TEI Roma (https://roma.tei-c.org/) as "RELAX NG schema (XML syntax)".';
const ROMA_KO =
  'TEI Roma(https://roma.tei-c.org/)에서 "RELAX NG schema (XML syntax)"로 내려받은 .rng 파일을 사용하세요.';

export const en = {
  // ─── schema files (schemaFile.ts, SchemaEngine.ts) ───
  'schema.selectedFile': 'the selected file',
  'schema.romaHint': ROMA_EN,
  'schema.rngOld': (file: string) =>
    `⚠️ ${file}: this is the old RELAX NG 0.9 format.\n\n` +
    'This editor reads RELAX NG 1.0 (xmlns="http://relaxng.org/ns/structure/1.0") only.\n\n' +
    '💡 What to do:\n' +
    '• Convert it again with trang: java -jar trang.jar old.rng new.rng\n' +
    `• ${ROMA_EN}`,
  'schema.rnc': (file: string) =>
    `⚠️ ${file}: RELAX NG Compact syntax (.rnc) is not supported.\n\n` +
    '💡 What to do:\n' +
    '• Convert it to the XML syntax with trang: java -jar trang.jar schema.rnc schema.rng\n' +
    `• ${ROMA_EN}`,
  'schema.dtd': (file: string) =>
    `⚠️ ${file}: DTDs are not supported.\n\n` +
    '💡 What to do:\n' +
    '• Convert it with trang: java -jar trang.jar schema.dtd schema.rng\n' +
    `• ${ROMA_EN}`,
  'schema.xsd': (file: string) =>
    `⚠️ ${file}: W3C XML Schema (.xsd) is not supported.\n\n` + '💡 What to do:\n' + `• ${ROMA_EN}`,
  'schema.odd': (file: string) =>
    `⚠️ ${file}: this is a TEI ODD (schema specification). An ODD cannot be used as a schema itself.\n\n` +
    '💡 What to do:\n' +
    '• Upload the ODD to TEI Roma (https://roma.tei-c.org/), download "RELAX NG schema (XML syntax)" and load that .rng file.',
  'schema.teiDocument': (file: string) =>
    `⚠️ ${file}: this is a TEI document, not a schema.\n\n` +
    'Choose a schema (.rng) file. To edit this file, open it with File › Open.',
  'schema.otherXml': (file: string) =>
    `⚠️ ${file}: not a RELAX NG schema.\n\n` +
    'The root element must be RELAX NG\'s <grammar> (xmlns="http://relaxng.org/ns/structure/1.0").\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.notXml': (file: string) =>
    `⚠️ ${file}: not an XML file.\n\n` +
    'Choose a RELAX NG schema file (XML syntax, .rng).\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.noElements': (file: string) =>
    `⚠️ ${file}: no element definition (<element>) was found in the schema.\n\n` +
    'The file seems to be empty or not RELAX NG.\n\n' +
    `💡 ${ROMA_EN}`,
  'schema.moreFiles': (count: number) => `… and ${count} more`,
  'schema.needsIncludes': (file: string, count: number, list: string) =>
    `⚠️ ${file}: this schema is split into several files, and ${count} of the files it includes ${count === 1 ? 'is' : 'are'} missing:\n` +
    `${list}\n\n` +
    'The schema was not registered (it cannot check anything with parts missing).\n\n' +
    '💡 What to do:\n' +
    `• Load the schema again and choose ${file} together with the files above in the file dialog (Ctrl/⌘+click). When dragging, drop them together.\n` +
    '• Or open the folder that holds the schema files as a project (Open Project) and use the schema from there.\n' +
    '• Or load a single flattened schema: java -jar jing.jar -s schema.rng > flat.rng',
  'schema.includeError': (file: string, detail: string) =>
    `⚠️ ${file}: the files of this multi-file schema could not be combined.\n\n${detail}\n\n` +
    "The schema was not registered. Its files do not fit together as the RELAX NG specification requires (4.6 externalRef, 4.7 include) — tell the schema's author, or use a flattened schema.",
  'schema.ambiguousSet': (list: string) =>
    '⚠️ Several schema files were chosen together, and it is not clear which one is the main schema:\n' +
    list +
    '\n\nChoose one main schema and only the files it includes (include/externalRef).',
  'schema.notWellFormed': (file: string, detail: string) =>
    `⚠️ ${file}: the file has XML syntax errors and cannot be read.\n\n` +
    (detail ? `${detail}\n\n` : '') +
    'The file may be damaged, or its download was cut short. Download the schema file again.',
  'schema.schematronNotSchema': (file: string) =>
    `⚠️ ${file}: this is a Schematron rules file.\n\nIt holds rules, not a schema: load it with the "Rules…" button in the toolbar.`,

  // ─── schema intake (SchemaIntake.tsx) ───
  'intake.noticeTitle': 'Schema notice',
  'intake.rulesUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the Schematron rules could not be read.\n\n${detail}`,
  'intake.schemaUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the schema could not be read.\n\n${detail}`,
  'intake.unknownError': 'unknown error',
  'intake.schematronInSet': (path: string) =>
    `⚠️ ${path}: this is a Schematron rules file. Load it separately from the schema files, with the "Rules…" button in the toolbar.`,
  'intake.notASchema': (path: string) => `⚠️ ${path}: not a schema.`,
  'intake.setNotLoaded': (why: string) =>
    `${why}\n\n(The other files chosen with it were not loaded either.)`,
  'intake.fileUnreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the file could not be read.\n\n${detail}`,
  'intake.rngTitle': 'RELAX NG schema',
  'intake.rngQuestion': (file: string) =>
    `"${file}" is a RELAX NG schema file. Check documents against this schema? ("Open as document" edits the schema file itself.)`,
  'intake.rngQuestionSet': (file: string, count: number, names: string) =>
    `"${file}" is a RELAX NG schema file; the ${count} file${count === 1 ? '' : 's'} dropped with it (${names}) will be loaded too. Check documents against this schema? ("Open as document" edits the schema files themselves.)`,
  'intake.useAsSchema': 'Use as schema',
  'intake.openAsDocument': 'Open as document',

  // ─── declared schemas (schemaDetector.ts) ───
  'declared.dtd': (href: string) => `DTD schemas are not supported: ${href}`,
  'declared.dtdHint':
    'Convert the DTD to RELAX NG (.rng):\n' +
    '• with trang: java -jar trang.jar schema.dtd schema.rng\n' +
    '• online: https://relaxng.org/jclark/trang.html',
  'declared.xsd': (href: string) => `XSD schemas are not supported: ${href}`,
  'declared.xsdHint': 'Convert the XSD to RELAX NG (.rng).',
  'declared.rnc': (href: string) => `RNC (RELAX NG Compact) is not supported: ${href}`,
  'declared.rncHint':
    'Convert the RNC to RNG (RELAX NG XML syntax):\n• with trang: java -jar trang.jar schema.rnc schema.rng',
  'declared.warnings': '⚠️ Schema warnings:\n',
  'declared.recommended': '💡 Recommended:\n',
  'declared.roma': 'Download a .rng schema from https://roma.tei-c.org/.\n\n',
  'declared.or': 'Or: ',

  // ─── Schematron rules picker (SchematronSelector.tsx) ───
  'rules.noticeTitle': 'Rules notice',
  'rules.rngGiven': (file: string) =>
    `⚠️ ${file}: this is a RELAX NG schema file.\n\n` +
    'Load schemas with the "Load…" button next to the schema list. Schematron rules inside a schema are read at the same time.',
  'rules.unreadable': (file: string, detail: string) =>
    `⚠️ ${file}: the Schematron rules could not be read.\n\n${detail}`,

  // ─── error boundary ───
  'errorBoundary.title': (label: string) => `Something went wrong while showing ${label}`,
  'errorBoundary.titleNoLabel': 'Something went wrong',
  'errorBoundary.detail': 'Your edits are still there. Try again, or switch to another tab.',
  'errorBoundary.retry': 'Try again',
  'errorBoundary.panel': 'the panel',

  // ─── AI panel (demo) ───
  'ai.error': (message: string) => `An error occurred: ${message}`,
  'ai.selectFirst': 'Select some text first',
  'ai.waiting': 'Waiting for the answer…',
  'ai.placeholder': 'Type a message… (Enter to send)',
  'ai.placeholderShort': 'Type a message…',
  'ai.copy': '📋 Copy',
  'ai.copied': '✓ Copied',
  'ai.selectedText': 'Selected text:',
  'ai.actionBlock': '_[Action block — apply with the buttons below]_',
  'ai.mockEmpty': 'How can I help? Ask about TEI XML encoding.',
  'ai.action.explain.label': 'Explain selection',
  'ai.action.explain.description': 'Explains the selected text or tags',
  'ai.action.explain.prompt':
    'Please explain the selected part. Which TEI tags are used, and what does each do?',
  'ai.action.fix.label': 'Fix errors',
  'ai.action.fix.description': 'Analyses the validation errors of this document and suggests fixes',
  'ai.action.fix.prompt':
    'This document has validation errors. Please analyse the cause of each and suggest how to fix it.',
  'ai.action.header.label': 'Generate header',
  'ai.action.header.description': 'Generates a teiHeader metadata template',
  'ai.action.header.prompt':
    'Please generate a suitable teiHeader for this document, with titleStmt, publicationStmt and sourceDesc.',
  'ai.action.structure.label': 'Analyse structure',
  'ai.action.structure.description': 'Analyses the document structure and suggests improvements',
  'ai.action.structure.prompt':
    'Please analyse the structure of this TEI document. Which elements are used, and what could be improved?',

  // ─── settings ───
  'settings.language': 'Language',

  // ─── embedding, links, OS launch (v0.10.0) ───
  'embed.waiting': 'Embedded editor — waiting for the page that embeds it to connect',
  'embed.notFramed':
    'Embed mode: this page is not inside another page, so nothing can control it. Nothing is stored in this mode.',
  'embed.controlledBy': (origin: string) => `Embedded editor — controlled by ${origin}`,
  'embed.storageNote': 'Nothing is stored in this browser; saving hands the text to that page.',
  'embed.readOnly': 'Read-only',
  'embed.noHost': 'No page is connected to receive the text — nothing was saved.',
  'embed.savedToHost': 'Sent to the page for saving.',
  'link.opened': (name: string) => `Opened ${name} from the link — it is not saved anywhere yet.`,
  'link.tooLarge': (limit: string) =>
    `The document in this link is larger than ${limit} and was not opened.`,
  'link.unreadable': 'The document in this link could not be read (damaged or incomplete link).',
  'link.unsupported': 'This browser cannot open documents carried in links.',
  'link.copy': 'Copy Link to This Document',
  'link.copied': (name: string) =>
    `Link to ${name} copied. Anyone who opens it gets the full text of the document — it is inside the link.`,
  'link.copyTooLarge': (limit: string) =>
    `This document is too large for a link (the limit is ${limit} of link text). Save it as a file instead.`,
  'link.copyFailed': 'The link could not be copied to the clipboard.',
  'launch.notOpened': (name: string, reason: string) => `${name} could not be opened: ${reason}`,
};

export type MessageKey = keyof typeof en;
export type Messages = {
  [K in MessageKey]: (typeof en)[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : string;
};

export const ko: Messages = {
  'schema.selectedFile': '선택한 파일',
  'schema.romaHint': ROMA_KO,
  'schema.rngOld': (file) =>
    `⚠️ ${file}: 옛 RELAX NG 0.9 형식입니다.\n\n` +
    '이 편집기는 RELAX NG 1.0(xmlns="http://relaxng.org/ns/structure/1.0")만 읽습니다.\n\n' +
    '💡 해결 방법:\n' +
    '• trang으로 다시 변환: java -jar trang.jar old.rng new.rng\n' +
    `• ${ROMA_KO}`,
  'schema.rnc': (file) =>
    `⚠️ ${file}: RELAX NG Compact(.rnc) 형식은 지원하지 않습니다.\n\n` +
    '💡 해결 방법:\n' +
    '• trang으로 XML 문법으로 변환: java -jar trang.jar schema.rnc schema.rng\n' +
    `• ${ROMA_KO}`,
  'schema.dtd': (file) =>
    `⚠️ ${file}: DTD는 지원하지 않습니다.\n\n` +
    '💡 해결 방법:\n' +
    '• trang으로 변환: java -jar trang.jar schema.dtd schema.rng\n' +
    `• ${ROMA_KO}`,
  'schema.xsd': (file) =>
    `⚠️ ${file}: W3C XML Schema(.xsd)는 지원하지 않습니다.\n\n` +
    '💡 해결 방법:\n' +
    `• ${ROMA_KO}`,
  'schema.odd': (file) =>
    `⚠️ ${file}: TEI ODD(스키마 명세) 문서입니다. ODD 자체는 스키마로 쓸 수 없습니다.\n\n` +
    '💡 해결 방법:\n' +
    '• TEI Roma(https://roma.tei-c.org/)에 이 ODD를 올린 뒤 "RELAX NG schema (XML syntax)"로 내려받아 그 .rng 파일을 올리세요.',
  'schema.teiDocument': (file) =>
    `⚠️ ${file}: 스키마가 아니라 TEI 문서입니다.\n\n` +
    '스키마(.rng) 파일을 골라 주세요. 이 파일을 편집하려면 File › Open으로 여세요.',
  'schema.otherXml': (file) =>
    `⚠️ ${file}: RELAX NG 스키마가 아닙니다.\n\n` +
    '최상위 요소가 RELAX NG의 <grammar>(xmlns="http://relaxng.org/ns/structure/1.0")여야 합니다.\n\n' +
    `💡 ${ROMA_KO}`,
  'schema.notXml': (file) =>
    `⚠️ ${file}: XML 파일이 아닙니다.\n\n` +
    'RELAX NG 스키마(XML 문법, .rng) 파일을 골라 주세요.\n\n' +
    `💡 ${ROMA_KO}`,
  'schema.noElements': (file) =>
    `⚠️ ${file}: 스키마에서 요소 정의(<element>)를 하나도 찾지 못했습니다.\n\n` +
    '파일이 비어 있거나 RELAX NG 문법이 아닌 것 같습니다.\n\n' +
    `💡 ${ROMA_KO}`,
  'schema.moreFiles': (count) => `… 외 ${count}개`,
  'schema.needsIncludes': (file, count, list) =>
    `⚠️ ${file}: 여러 파일로 나뉜 스키마인데, 불러오는 파일 ${count}개가 없습니다:\n` +
    `${list}\n\n` +
    '스키마를 등록하지 않았습니다(일부만으로는 검사할 수 없습니다).\n\n' +
    '💡 해결 방법:\n' +
    `• 스키마를 다시 올릴 때 ${file}와(과) 위 파일들을 파일 선택 창에서 함께 고르세요(Ctrl/⌘+클릭). 끌어다 놓을 때도 함께 놓으면 됩니다.\n` +
    '• 또는 스키마 파일들이 든 폴더를 프로젝트로 연 뒤(Open Project) 그 안의 스키마를 사용하세요.\n' +
    '• 하나로 합친 스키마를 올려도 됩니다: java -jar jing.jar -s schema.rng > flat.rng',
  'schema.includeError': (file, detail) =>
    `⚠️ ${file}: 여러 파일로 나뉜 스키마를 하나로 합치지 못했습니다.\n\n${detail}\n\n` +
    '스키마를 등록하지 않았습니다. RELAX NG 명세(4.6 externalRef, 4.7 include)에 맞지 않는 구성입니다 — 스키마 작성자에게 알리거나 하나로 합친 스키마를 쓰세요.',
  'schema.ambiguousSet': (list) =>
    '⚠️ 여러 스키마 파일을 함께 골랐는데, 어느 것이 주 스키마인지 정할 수 없습니다:\n' +
    list +
    '\n\n주 스키마 하나와 그 스키마가 불러오는(include/externalRef) 파일들만 함께 고르세요.',
  'schema.notWellFormed': (file, detail) =>
    `⚠️ ${file}: XML 형식 오류가 있어 읽을 수 없습니다.\n\n` +
    (detail ? `${detail}\n\n` : '') +
    '파일이 손상되었거나 내려받기가 중간에 끊겼을 수 있습니다. 스키마 파일을 다시 받아 보세요.',
  'schema.schematronNotSchema': (file) =>
    `⚠️ ${file}: Schematron 규칙 파일입니다.\n\n스키마가 아니라 규칙이므로 도구 모음의 "Rules..." 버튼으로 올려 주세요.`,

  'intake.noticeTitle': '스키마 알림',
  'intake.rulesUnreadable': (file, detail) =>
    `⚠️ ${file}: Schematron 규칙을 읽지 못했습니다.\n\n${detail}`,
  'intake.schemaUnreadable': (file, detail) => `⚠️ ${file}: 스키마를 읽지 못했습니다.\n\n${detail}`,
  'intake.unknownError': '알 수 없는 오류',
  'intake.schematronInSet': (path) =>
    `⚠️ ${path}: Schematron 규칙 파일입니다. 스키마 파일들과 따로, 도구 모음의 "Rules..." 버튼으로 올려 주세요.`,
  'intake.notASchema': (path) => `⚠️ ${path}: 스키마가 아닙니다.`,
  'intake.setNotLoaded': (why) => `${why}\n\n(함께 고른 다른 파일도 불러오지 않았습니다.)`,
  'intake.fileUnreadable': (file, detail) => `⚠️ ${file}: 파일을 읽지 못했습니다.\n\n${detail}`,
  'intake.rngTitle': 'RELAX NG 스키마',
  'intake.rngQuestion': (file) =>
    `"${file}"은(는) RELAX NG 스키마 파일입니다. 이 스키마로 문서를 검사할까요? ("문서로 열기"를 고르면 스키마 파일 자체를 편집합니다.)`,
  'intake.rngQuestionSet': (file, count, names) =>
    `"${file}"은(는) RELAX NG 스키마 파일이고, 함께 놓은 ${count}개 파일(${names})을 불러옵니다. 이 스키마로 문서를 검사할까요? ("문서로 열기"를 고르면 스키마 파일들 자체를 편집합니다.)`,
  'intake.useAsSchema': '스키마로 사용',
  'intake.openAsDocument': '문서로 열기',

  'declared.dtd': (href) => `DTD 스키마는 지원되지 않습니다: ${href}`,
  'declared.dtdHint':
    'DTD를 RelaxNG(.rng)로 변환하세요:\n' +
    '• trang 사용: java -jar trang.jar schema.dtd schema.rng\n' +
    '• 온라인: https://relaxng.org/jclark/trang.html',
  'declared.xsd': (href) => `XSD 스키마는 지원되지 않습니다: ${href}`,
  'declared.xsdHint': 'XSD를 RelaxNG(.rng)로 변환하세요.',
  'declared.rnc': (href) => `RNC(Compact RelaxNG)는 지원되지 않습니다: ${href}`,
  'declared.rncHint':
    'RNC를 RNG(XML RelaxNG)로 변환하세요:\n• trang 사용: java -jar trang.jar schema.rnc schema.rng',
  'declared.warnings': '⚠️ 스키마 경고:\n',
  'declared.recommended': '💡 권장 사항:\n',
  'declared.roma': 'https://roma.tei-c.org/ 에서 .rng 스키마를 다운로드 받으세요.\n\n',
  'declared.or': '혹은, ',

  'rules.noticeTitle': '규칙 알림',
  'rules.rngGiven': (file) =>
    `⚠️ ${file}: RELAX NG 스키마 파일입니다.\n\n` +
    '스키마는 스키마 목록 옆의 "Load…" 버튼으로 올려 주세요. 스키마 안에 들어 있는 Schematron 규칙은 그때 함께 읽습니다.',
  'rules.unreadable': (file, detail) =>
    `⚠️ ${file}: Schematron 규칙을 읽지 못했습니다.\n\n${detail}`,

  'errorBoundary.title': (label) => `${label}을(를) 표시하는 중 문제가 발생했습니다`,
  'errorBoundary.titleNoLabel': '문제가 발생했습니다',
  'errorBoundary.detail': '편집 내용은 그대로 있습니다. 다시 시도하거나 다른 탭으로 전환하세요.',
  'errorBoundary.retry': '다시 시도',
  'errorBoundary.panel': '패널',

  'ai.error': (message) => `오류가 발생했습니다: ${message}`,
  'ai.selectFirst': '텍스트를 먼저 선택하세요',
  'ai.waiting': '응답 대기 중...',
  'ai.placeholder': '메시지 입력... (Enter로 전송)',
  'ai.placeholderShort': '메시지 입력...',
  'ai.copy': '📋 복사',
  'ai.copied': '✓ 복사됨',
  'ai.selectedText': '선택된 텍스트:',
  'ai.actionBlock': '_[액션 블록 - 아래 버튼으로 적용]_',
  'ai.mockEmpty': '어떻게 도와드릴까요? TEI XML 인코딩에 대해 질문해 주세요.',
  'ai.action.explain.label': '선택 설명',
  'ai.action.explain.description': '선택한 텍스트나 태그에 대해 설명합니다',
  'ai.action.explain.prompt':
    '선택한 부분에 대해 설명해 주세요. 어떤 TEI 태그가 사용되었고, 각 태그의 역할은 무엇인가요?',
  'ai.action.fix.label': '오류 수정',
  'ai.action.fix.description': '현재 문서의 검증 오류를 분석하고 수정 방법을 제안합니다',
  'ai.action.fix.prompt':
    '현재 문서에 검증 오류가 있습니다. 각 오류의 원인을 분석하고 수정 방법을 제안해 주세요.',
  'ai.action.header.label': '헤더 생성',
  'ai.action.header.description': 'teiHeader 메타데이터 템플릿을 생성합니다',
  'ai.action.header.prompt':
    '이 문서에 적합한 teiHeader를 생성해 주세요. titleStmt, publicationStmt, sourceDesc를 포함해 주세요.',
  'ai.action.structure.label': '구조 분석',
  'ai.action.structure.description': '문서 구조를 분석하고 개선점을 제안합니다',
  'ai.action.structure.prompt':
    '이 TEI 문서의 구조를 분석해 주세요. 어떤 엘리먼트들이 사용되었고, 구조적으로 개선할 점이 있나요?',

  'settings.language': '언어',

  'embed.waiting': '삽입된 편집기 — 이 편집기를 삽입한 페이지의 연결을 기다리는 중',
  'embed.notFramed':
    '삽입 모드: 이 페이지는 다른 페이지 안에 있지 않아 아무도 제어할 수 없습니다. 이 모드에서는 아무것도 저장하지 않습니다.',
  'embed.controlledBy': (origin) => `삽입된 편집기 — ${origin} 이(가) 제어 중`,
  'embed.storageNote':
    '이 브라우저에는 아무것도 저장하지 않습니다. 저장하면 텍스트를 그 페이지에 넘깁니다.',
  'embed.readOnly': '읽기 전용',
  'embed.noHost': '텍스트를 받을 페이지가 연결되어 있지 않아 저장하지 못했습니다.',
  'embed.savedToHost': '저장하도록 페이지에 보냈습니다.',
  'link.opened': (name) => `링크에서 ${name} 을(를) 열었습니다. 아직 어디에도 저장되지 않았습니다.`,
  'link.tooLarge': (limit) => `이 링크의 문서가 ${limit}보다 커서 열지 않았습니다.`,
  'link.unreadable': '이 링크의 문서를 읽을 수 없습니다(손상되었거나 잘린 링크).',
  'link.unsupported': '이 브라우저는 링크에 담긴 문서를 열 수 없습니다.',
  'link.copy': '이 문서의 링크 복사',
  'link.copied': (name) =>
    `${name} 의 링크를 복사했습니다. 링크를 여는 사람은 누구나 문서 전체 텍스트를 볼 수 있습니다 — 텍스트가 링크 안에 들어 있습니다.`,
  'link.copyTooLarge': (limit) =>
    `이 문서는 링크로 만들기에 너무 큽니다(링크 텍스트 한도 ${limit}). 파일로 저장하세요.`,
  'link.copyFailed': '링크를 클립보드에 복사하지 못했습니다.',
  'launch.notOpened': (name, reason) => `${name} 을(를) 열지 못했습니다: ${reason}`,
};
