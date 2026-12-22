/**
 * Korean (v0.8.0; complete UI since v0.10.1). Loaded on demand — never in
 * the main bundle (see messages.ts).
 *
 * Glossary (keep consistent):
 *   schema 스키마 · grammar 문법 · element 요소 · attribute 속성 · document 문서
 *   tag 태그 · rules (Schematron) 규칙 · check / validate 검사 · valid 유효
 *   well-formed 정형(整形) · error 오류 · warning 경고 · problem 문제
 *   reference warning 참조 경고 · workspace / project folder 프로젝트 폴더
 *   file 파일 · tab 탭 · open 열기 · save 저장 · close 닫기 · load 불러오기
 *   snippet 스니펫 · special character 특수 문자 · outline 개요 · preview 미리 보기
 *   command palette 명령 팔레트 · shortcut 단축키 · upload(ed) 올린
 *   Untranslated: TEI, XML, RELAX NG, Schematron, XPath, ODD, element and
 *   attribute names, file names, key names.
 */
import type { Messages } from './messages';
import { uiKo } from './ko/index';

const ROMA_KO =
  'TEI Roma(https://roma.tei-c.org/)에서 "RELAX NG schema (XML syntax)"로 내려받은 .rng 파일을 사용하세요.';

export const ko: Messages = {
  'schema.selectedFile': '선택한 파일',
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
    '스키마(.rng) 파일을 골라 주세요. 이 파일을 편집하려면 파일 › 파일 열기로 여세요.',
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
    '• 또는 스키마 파일들이 든 폴더를 프로젝트로 연 뒤(프로젝트 열기) 그 안의 스키마를 사용하세요.\n' +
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
    `⚠️ ${file}: Schematron 규칙 파일입니다.\n\n스키마가 아니라 규칙이므로 도구 모음의 "규칙..." 버튼으로 올려 주세요.`,

  'intake.noticeTitle': '스키마 알림',
  'intake.rulesUnreadable': (file, detail) =>
    `⚠️ ${file}: Schematron 규칙을 읽지 못했습니다.\n\n${detail}`,
  'intake.schemaUnreadable': (file, detail) => `⚠️ ${file}: 스키마를 읽지 못했습니다.\n\n${detail}`,
  'intake.unknownError': '알 수 없는 오류',
  'intake.schematronInSet': (path) =>
    `⚠️ ${path}: Schematron 규칙 파일입니다. 스키마 파일들과 따로, 도구 모음의 "규칙..." 버튼으로 올려 주세요.`,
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
    '스키마는 스키마 목록 옆의 "불러오기…" 버튼으로 올려 주세요. 스키마 안에 들어 있는 Schematron 규칙은 그때 함께 읽습니다.',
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
  'embed.editing': (unsaved) => `편집 중${unsaved ? ' — 저장하지 않은 변경 있음' : ''}`,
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
  ...uiKo,
};
