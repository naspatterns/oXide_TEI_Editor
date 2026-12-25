/** Korean messages: panels (v0.10.1). Glossary: ../ko.ts. */
import type { Translation } from '../messages';
import type { panelsEn } from '../en/panels';

export const panelsKo: Translation<typeof panelsEn> = {
  // ─── shared ───
  'panels.close': '닫기',
  'panels.cancel': '취소',
  'panels.outline': '개요',
  'panels.preview': '미리 보기',
  'panels.problems': '문제',
  'panels.line': (line) => `${line}행`,
  'panels.lineShort': (line) => `${line}행`,
  'panels.lineMessage': (line, message) => `${line}행: ${message}`,
  'panels.lineColumn': (line, column) => `${line}행, ${column}열`,
  'panels.goToLine': (line) => `${line}행으로 이동`,
  'panels.errors': (n) => `오류 ${n}건`,
  'panels.warnings': (n) => `경고 ${n}건`,
  'panels.referenceWarnings': (n) => `참조 경고 ${n}건`,
  'panels.level.full': '전체 검사',
  'panels.level.limited': '제한 검사',
  'panels.level.basic': '기본 검사',
  'panels.level.none': '스키마 검사 안 함',

  // ─── app shell, right panel ───
  'panels.shell.toolbar': '주 도구 모음',
  'panels.shell.workspace': '편집 영역',
  'panels.right.loading': '불러오는 중...',
  'panels.right.outlineTitle': 'XML 구조 트리',
  'panels.right.previewTitle': 'HTML로 렌더링한 미리 보기',
  'panels.right.problemsTitle': '프로젝트 폴더의 모든 파일 검사',
  'panels.right.aiTitle': 'AI 도우미 데모 — 미리 준비된 예시 답변이며 AI 모델이 아닙니다',
  'panels.right.aiLabel': 'AI 데모 (예시 답변, AI 모델 아님)',
  'panels.right.ai': 'AI (데모)',

  // ─── status bar ───
  'panels.status.label': '편집기 상태',
  'panels.status.errorsTitle': '클릭: 첫 오류로 이동 • 더블클릭: 모든 오류 보기',
  'panels.status.errorsAria': (n, more) =>
    `검사 오류 ${n}건${more ? ' 이상' : ''}. Enter를 누르면 첫 오류로 이동합니다.`,
  'panels.status.errorsSummary': (countLabel, _n, message) => `오류 ${countLabel}건: ${message}`,
  'panels.status.showAllTitle': '모든 문제를 종류별로 묶어 보기',
  'panels.status.showAllAria': (countLabel, n, kinds) =>
    `문제 ${countLabel}건 모두 보기${kinds < n ? ` (${kinds}종류)` : ''}`,
  'panels.status.showAll': (n, kinds) => (kinds < n ? `모두 (${kinds}종류)…` : '모두…'),
  'panels.status.restoring': '저장된 스키마를 복원하는 중…',
  'panels.status.loadingSchema': '스키마를 불러오는 중…',
  'panels.status.checking': '검사 중…',
  'panels.status.wellFormedLimitedAria': '문서가 정형입니다. 스키마로는 검사하지 않았습니다',
  'panels.status.wellFormedNoSchemaAria': '문서가 정형입니다. 스키마를 불러오지 않았습니다',
  'panels.status.wellFormedLimited': '정형 (스키마로 검사하지 않음)',
  'panels.status.wellFormedNoSchema': '정형 (스키마 검사 없음)',
  'panels.status.validAria': '문서가 유효합니다',
  'panels.status.valid': '유효',
  'panels.status.noErrorsAria': (limited) =>
    `오류 없음. ${limited ? '제한' : '기본'} 검사만 했습니다`,
  'panels.status.noErrors': (limited) => `오류 없음 (${limited ? '제한' : '기본'} 검사)`,
  'panels.status.limitedTitle':
    '전체 문법을 쓸 수 없어 더 단순한 규칙으로 검사했습니다 — 일부 오류를 놓칠 수 있습니다.',
  'panels.status.basicTitle':
    '이 스키마에는 쓸 수 있는 문법이 없어 더 단순한 규칙으로 검사했습니다 — 일부 오류를 놓칠 수 있습니다.',
  'panels.status.currentFile': '현재 파일',
  'panels.status.untitled': '제목 없음',
  'panels.status.cursorAria': (line, column) => `커서 위치: ${line}행 ${column}열`,
  'panels.status.missingTitle': (name) =>
    `이 문서는 ${name}.rng를 선언하지만 그 스키마를 불러오지 않았습니다. 클릭해서 파일을 고르세요.`,
  'panels.status.missing': (name) => `⚠ ${name}.rng 불러오지 않음 — 클릭해서 불러오기`,
  'panels.status.loadFailedTitle': (name, error) =>
    `${name} 스키마를 불러오지 못했습니다(${error}). 문서는 정형 여부만 검사합니다. 클릭해서 다시 시도하세요.`,
  'panels.status.loadingNamed': (name) => `${name} 불러오는 중…`,
  'panels.status.notInBuild': (name) => `${name}은(는) 이 빌드에 없음`,
  'panels.status.notInBuildTitle': (name) =>
    `이 편집기 사본에는 기본 제공 스키마가 없어(슬림 빌드) ${name}을(를) 쓸 수 없습니다. 문서는 정형 여부만 검사합니다. 스키마는 편집기를 넣은 페이지가 제공합니다.`,
  'panels.status.loadFailed': (name) => `⚠ ${name} 불러오지 못함 — 클릭해서 다시 시도`,
  'panels.status.grammarFailedTitle': (name, error) =>
    `${name}의 전체 문법을 불러오지 못했습니다(${error}). 일부 오류를 놓칠 수 있는 더 단순한 규칙으로 검사합니다. 클릭해서 다시 시도하세요.`,
  'panels.status.loadingGrammar': '전체 문법을 불러오는 중…',
  'panels.status.grammarFailed': '제한 검사 — 전체 문법을 불러오지 못함 (다시 시도)',
  'panels.status.entitiesLimited': '제한 검사 — 엔티티를 펼치지 않음',
  'panels.status.referencesTitle':
    '이 문서의 어떤 xml:id도 가리키지 않는 포인터(#id) 또는 형식이 잘못된 URI입니다. 유효성 오류가 아니라 경고입니다. View › Check References에서 이 검사를 끌 수 있습니다.',
  'panels.status.schemaAria': (name, elements, assumed) =>
    `스키마: ${name}, 요소 ${elements}개${assumed ? ' (가정함: 문서에 스키마 선언이 없음)' : ''}`,
  'panels.status.assumedTitle': (name) =>
    `문서에 스키마 선언(<?xml-model?>)이 없어 ${name}(으)로 가정합니다. 도구 모음에서 스키마를 고른 뒤 "Write to document"로 선언하세요.`,
  'panels.status.assumed': ' — 가정함, 선언 없음',
  'panels.status.hostSchema': ' — 이 편집기를 넣은 페이지가 제공',
  'panels.status.hostSchemaTitle': (name) =>
    `이 편집기를 넣은 페이지가 ${name} 스키마를 제공했습니다. 문서가 선언한 스키마와 관계없이 이 스키마로 검사합니다.`,
  'panels.status.basicChecking': '기본 검사',
  'panels.status.basicCheckingTitle':
    '이 스키마를 전체 문법으로 컴파일하지 못했습니다(편집기가 지원하지 않는 RELAX NG 구성을 씁니다). 그래서 문서를 더 단순한 규칙으로 검사합니다.',
  'panels.status.problemsHeading': (countLabel, n, kinds, refs) =>
    `문제 (${countLabel}건${kinds < n ? `, ${kinds}종류` : ''})` +
    (refs > 0 ? ` · 참조 경고 ${refs}건` : ''),
  'panels.status.closeProblems': '문제 목록 닫기',
  'panels.status.notChecked': '아직 검사하지 않았습니다.',
  'panels.status.noProblems': '이 문서에는 문제가 없습니다.',
  'panels.status.problemsList': '이 문서의 문제',

  // ─── grouped diagnostics ───
  'panels.diag.hide': '위치 숨기기',
  'panels.diag.show': '모든 위치 보기',
  'panels.diag.occurrences': (n) => `${n}회`,
  'panels.diag.locationsOf': (label) => `위치 목록: ${label}`,

  // ─── Problems panel (workspace validation) ───
  'panels.problems.gone': (path) =>
    `${path}이(가) 열린 폴더에 더 이상 없습니다 — 파일 트리를 새로 고치거나 다시 검사하세요.`,
  'panels.problems.openFailed': (path, error) => `${path}을(를) 열지 못했습니다: ${error}`,
  'panels.problems.runTitle': '프로젝트 폴더의 모든 XML 파일 검사',
  'panels.problems.needsFolder': '먼저 프로젝트 폴더를 여세요',
  'panels.problems.validating': (done, total) => `검사 중… ${done}/${total}`,
  'panels.problems.validate': '프로젝트 폴더 검사',
  'panels.problems.cancelAria': '프로젝트 폴더 검사 취소',
  'panels.problems.noFolder': '코퍼스 전체를 검사하려면 프로젝트 폴더를 여세요.',
  'panels.problems.intro':
    '“프로젝트 폴더 검사”를 실행하면 모든 XML 파일을 각자의 스키마와 사용 중인 Schematron 규칙으로 검사합니다.',
  'panels.problems.cancelled': (checked, total) =>
    `취소됨 — 일부 결과: 파일 ${total}개 중 ${checked}개만 검사했습니다.`,
  'panels.problems.filesChecked': (n) => `파일 ${n}개 검사함`,
  'panels.problems.schemaFilesSkipped': (n) => ` (스키마 파일 ${n}개 건너뜀)`,
  'panels.problems.schematronSkipped': (checks, files) =>
    `파일 ${files}개에서 Schematron 검사 ${checks}개를 평가하지 못했습니다(문제로 세지 않음).`,
  'panels.problems.levels': (breakdown) =>
    `검사 수준: ${breakdown}. 전체 문법 없이 검사한 파일에는 오류가 남아 있을 수 있습니다.`,
  'panels.problems.levelCount': (n, label) => `${label} ${n}개`,
  'panels.problems.cleanSoFar': '지금까지 검사한 파일에는 문제가 없습니다',
  'panels.problems.allValid': '✓ 모든 파일이 유효합니다',
  'panels.problems.cleanPartial': (full, total) =>
    `문제를 찾지 못했습니다 — 다만 파일 ${total}개 중 ${full}개만 전체 검사했습니다`,
  'panels.problems.refsBelow': ' (참조 경고는 아래에)',
  'panels.problems.levelTitle': '이 파일을 얼마나 철저히 검사했는지',
  'panels.problems.refTitle': '참조 경고 (어떤 xml:id도 가리키지 않는 포인터, 형식이 잘못된 URI)',
  'panels.problems.refCount': (n) => `참조 ${n}`,
  'panels.problems.skippedTitle': '이 파일에서 평가하지 못한 Schematron 검사',
  'panels.problems.notEvaluated': (n) => `${n}개 평가 못 함`,
  'panels.problems.listLabel': (file) => `${file}의 문제`,

  // ─── Schematron rules ───
  'panels.rules.counts': (active, skipped) => `활성 ${active} · 건너뜀 ${skipped}`,
  'panels.rules.schemaRules': (name) => `스키마 규칙 (${name})`,
  'panels.rules.projectRules': (name) => `프로젝트 규칙: ${name}`,
  'panels.rules.xpath1': (binding) =>
    `XPath 1.0 규칙 (${binding ? `queryBinding "${binding}"` : 'queryBinding 없음'})`,
  'panels.rules.xpath2': (binding) =>
    `XPath 2.0 규칙 (${binding ? `queryBinding "${binding}"` : 'queryBinding 없음'})`,
  'panels.rules.off': 'Schematron: 꺼짐',
  'panels.rules.button': (counts, here) =>
    `Schematron: ${counts}${here > 0 ? ` · 이 문서에서 ${here}개 평가 못 함` : ''}`,
  'panels.rules.buttonTitle': '어떤 Schematron 규칙이 실행되고 어떤 규칙을 왜 건너뛰는지',
  'panels.rules.loadingXPath2': ' (XPath 2.0 불러오는 중…)',
  'panels.rules.title': 'Schematron 규칙',
  'panels.rules.none': '이 문서에 적용되는 Schematron 규칙이 없습니다.',
  'panels.rules.turnedOff': ' — 꺼짐',
  'panels.rules.phase': (phase) => ` · 단계(phase) "${phase}"`,
  'panels.rules.engineLoaded': 'XPath 2.0 엔진을 불러왔습니다.',
  'panels.rules.engineLoading': (n) => `XPath 2.0 엔진을 불러오는 중… (검사 ${n}개 대기 중)`,
  'panels.rules.engineFailed': (error) => `XPath 2.0 엔진을 불러오지 못했습니다(${error}).`,
  'panels.rules.retrying': '다시 시도하는 중…',
  'panels.rules.retry': '다시 시도',
  'panels.rules.skipsOf': (label) => `${label}에서 건너뛴 검사`,
  'panels.rules.checks': (n) => `검사 ${n}개: `,
  'panels.rules.onDocument': '이 문서에서',
  'panels.rules.note':
    '건너뛴 검사는 오류로 보고하지 않습니다. 문서가 건너뛴 규칙을 어기고 있을 수도 있습니다.',

  // ─── problem report dialog (the report text itself stays English) ───
  'panels.report.copied': '보고 내용을 클립보드에 복사했습니다',
  'panels.report.copyFailed': '복사하지 못했습니다 — 텍스트를 선택해 직접 복사하세요',
  'panels.report.title': '문제 보고',
  'panels.report.question': '무슨 일이 있었고, 원래 무엇을 기대했나요?',
  'panels.report.placeholder': '예: .rng 파일을 올렸더니 유효한 문서에 오류가 표시됩니다…',
  'panels.report.details': '함께 보낼 세부 정보',
  'panels.report.note':
    '문서의 텍스트와 파일 이름은 포함되지 않습니다. 보고 내용을 직접 복사하거나 이슈 양식을 열기 전에는 아무것도 전송되지 않습니다.',
  'panels.report.copy': '보고 내용 복사',
  'panels.report.openIssue': 'GitHub 이슈 열기…',

  // ─── preview (its own messages; the rendered document is not translated) ───
  'panels.preview.parseError': (detail) => `XML 구문 분석 오류: ${detail}`,
  'panels.preview.unparsable': 'XML을 분석할 수 없습니다',

  // ─── editor chrome ───
  'panels.breadcrumb.empty': '문서 경로 없음',
  'panels.tabs.close': '닫기',
  'panels.tabs.closeOthers': '다른 탭 닫기',
  'panels.tabs.closeAll': '모두 닫기',
  'panels.tabs.copyPath': '경로 복사',
  'panels.tabs.list': '열린 문서',
  'panels.tabs.unsaved': (name) => `${name} (저장하지 않은 변경 있음)`,
  'panels.tabs.closeTab': '탭 닫기',
  'panels.tabs.closeNamed': (name) => `${name} 닫기`,
  'panels.tabs.fontSmaller': '편집기 글꼴 크기 줄이기',
  'panels.tabs.fontLarger': '편집기 글꼴 크기 키우기',
  'panels.tabs.unsavedTitle': '저장하지 않은 변경',
  'panels.tabs.unsavedMessage': (name) =>
    `"${name}"에 저장하지 않은 변경이 있습니다. 그래도 닫을까요?`,
  'panels.quickTag.title': '태그로 감싸기',
  'panels.quickTag.filter': '태그 거르기... (↑↓로 이동)',
  'panels.quickTag.count': (n) => `태그 ${n}개`,
  'panels.quickTag.required': (attrs) => `필수: ${attrs}`,
  'panels.quickTag.custom': (name) => `Enter를 누르면 <${name}>(으)로 감쌉니다`,
  'panels.quickTag.more': (n) => `+ 태그 ${n}개 더...`,
  'panels.editor.empty': '열린 문서 없음',
  'panels.editor.hintNew': 'Ctrl+N으로 새 문서 만들기',
  'panels.editor.hintOpen': '또는 Ctrl+O로 파일 열기',
  'panels.editor.hintDrag': '또는 XML 파일을 여기로 끌어다 놓기',
  'panels.editor.drop': 'XML 파일을 놓으면 열고, .rng 스키마를 놓으면 스키마로 사용합니다',
  'panels.completion.closeTag': '닫는 태그',
  'panels.completion.required': (doc) => `(필수) ${doc}`,

  // ─── outline ───
  'panels.outline.fontSmaller': '개요 글꼴 크기 줄이기',
  'panels.outline.fontLarger': '개요 글꼴 크기 키우기',
  'panels.outline.tree': '문서 개요',
  'panels.outline.parseIssues': (n) => `⚠ 구문 분석 문제 (${n})`,
  'panels.outline.moreIssues': (n) => `+ ${n}건 더...`,
  'panels.outline.unparsable': 'XML 구조를 분석할 수 없습니다.',
  'panels.outline.fixFirst': '먼저 구문 오류를 고치세요.',
};
