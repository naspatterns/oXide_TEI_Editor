/** Korean messages: app (v0.10.1). Glossary: ../ko.ts. */
import type { Translation } from '../messages';
import type { appEn } from '../en/app';

export const appKo: Translation<typeof appEn> = {
  // ─── shared ───
  'app.common.close': '닫기',
  'app.common.cancel': '취소',
  'app.loading': '불러오는 중...',

  // ─── menu bar ───
  'app.menu.file': '파일',
  'app.menu.edit': '편집',
  'app.menu.view': '보기',
  'app.menu.insert': '삽입',
  'app.menu.help': '도움말',
  'app.menu.newDocument': '새 문서',
  'app.menu.newEmptyTab': '빈 탭 새로 열기',
  'app.menu.openFile': '파일 열기',
  'app.menu.save': '저장',
  'app.menu.saveAs': '다른 이름으로 저장...',
  'app.menu.closeTab': '탭 닫기',
  'app.menu.undo': '실행 취소',
  'app.menu.redo': '다시 실행',
  'app.menu.find': '찾기',
  'app.menu.replace': '바꾸기',
  'app.menu.toggleExplorer': '파일 탐색기 보이기/숨기기',
  'app.menu.codeView': '코드 보기',
  'app.menu.splitView': '분할 보기',
  'app.menu.preview': '미리 보기',
  'app.menu.toggleTheme': '어두운/밝은 테마 전환',
  'app.menu.referenceChecks': '참조 검사(#id 포인터, URI)',
  'app.menu.commandPalette': '명령 팔레트',
  'app.menu.specialCharacter': '특수 문자…',
  'app.menu.snippet': '스니펫…',
  'app.menu.keyboardShortcuts': '단축키',
  'app.menu.reportProblem': '문제 보고…',
  'app.menu.about': 'oXide TEI Editor 정보',

  // ─── toolbar buttons ───
  'app.toolbar.schema': '스키마',
  'app.toolbar.wrapTip': '선택 영역을 태그로 감싸기',
  'app.toolbar.wrapHint': '먼저 텍스트를 선택하세요',
  'app.toolbar.wrap': '감싸기',
  'app.toolbar.searchTip': '태그 검색',
  'app.toolbar.search': '검색',
  'app.toolbar.editorViewTip': '편집기 보기',
  'app.toolbar.splitViewTip': '분할 보기',
  'app.toolbar.previewViewTip': '미리 보기',
  'app.toolbar.code': '코드',
  'app.toolbar.split': '분할',
  'app.toolbar.preview': '미리 보기',

  // ─── command palette ───
  'app.cmd.loadSchema': '스키마 불러오기(.rng)...',
  'app.cmd.showProblems': '모든 문제 보기',
  'app.cmd.insertCharacter': '특수 문자 삽입…',
  'app.cmd.insertSnippet': '스니펫 삽입…',
  'app.category.file': '파일',
  'app.category.edit': '편집',
  'app.category.view': '보기',
  'app.category.search': '검색',
  'app.category.schema': '스키마',
  'app.category.insert': '삽입',
  'app.category.help': '도움말',
  'app.category.other': '기타',
  'app.palette.placeholder': '명령을 입력하거나 검색하세요...',
  'app.palette.searchLabel': '명령 검색',
  'app.palette.listLabel': '명령',
  'app.palette.empty': '일치하는 명령이 없습니다',
  'app.palette.navigate': '↑↓ 이동',
  'app.palette.select': '↵ 선택',
  'app.palette.close': 'esc 닫기',

  // ─── context menu ───
  'app.contextMenu.label': '컨텍스트 메뉴',

  // ─── App.tsx ───
  'app.opened': (name) => `${name} 파일을 열었습니다`,
  'app.alreadyOpen': (name) => `${name}은(는) 이미 열려 있어 그 탭으로 전환했습니다`,
  'app.openFailed': (detail) => `파일을 열 수 없습니다: ${detail}`,
  'app.insertNeedsEditor': '먼저 코드 편집기에서 문서를 여세요.',
  'app.autosave.saveUnavailable':
    '이 브라우저 세션에서는 자동 저장을 사용할 수 없습니다(주로 개인 정보 보호/시크릿 모드). 닫기 전에 직접 저장하세요.',
  'app.autosave.loadUnavailable':
    '복구할 자동 저장본을 확인하지 못했습니다(저장소를 사용할 수 없음).',
  'app.recovery.recovered': (count) =>
    count === 1 ? '문서를 복구했습니다' : `문서 ${count}개를 복구했습니다`,
  'app.recovery.failed': (names) =>
    `${names}을(를) 복구하지 못했습니다 — 자동 저장본은 그대로 두었다가 다음에 다시 제안합니다.`,
  'app.recovery.untitled': '제목 없음',
  'app.about.message': (version) =>
    `v${version}\n\n디지털 인문학 연구자를 위한 가벼운 브라우저 기반 TEI XML 편집기입니다.\n\n• 스키마 기반 자동 완성\n• 실시간 검사\n• 여러 문서 탭\n• 어두운/밝은 테마`,
  'app.conflict.title': '디스크의 파일이 바뀜',
  'app.conflict.message': (name) =>
    `"${name}" 파일이 이 탭에서 열거나 마지막으로 저장한 뒤에 디스크에서 바뀌었습니다(다른 프로그램이나 다른 탭에서). 이 탭의 텍스트로 파일을 덮어쓸까요? (취소하면 아무것도 쓰지 않습니다. 둘 다 남기려면 다른 이름으로 저장하세요.)`,
  'app.conflict.overwrite': '덮어쓰기',
  'app.unsaved.title': '저장하지 않은 변경 사항',
  'app.unsaved.message': (name) =>
    `"${name}"에 저장하지 않은 변경 사항이 있습니다. 그래도 닫을까요?`,

  // ─── Help ───
  'app.help.title': '단축키',
  'app.help.listLabel': '단축키 목록',
  'app.help.tip': '💡 팁: 개요 패널에서 노드를 클릭하면 편집기의 해당 줄로 이동합니다.',
  'app.help.section.file': '파일과 탭',
  'app.help.section.view': '보기',
  'app.help.section.edit': '편집',
  'app.help.section.editor': '편집기',
  'app.help.section.problems': '문제',
  'app.help.section.insert': '삽입',
  'app.help.section.autocomplete': '자동 완성',
  'app.shortcut.newDocument': '새 문서(템플릿에서)',
  'app.shortcut.newEmptyTab': '빈 탭 새로 열기',
  'app.shortcut.openFile': '파일 열기',
  'app.shortcut.save': '저장',
  'app.shortcut.saveAs': '다른 이름으로 저장…',
  'app.shortcut.closeTab': '탭 닫기',
  'app.shortcut.goToTab': '탭 1 … 8로 이동',
  'app.shortcut.commandPalette': '명령 팔레트',
  'app.shortcut.toggleExplorer': '파일 탐색기 보이기/숨기기',
  'app.shortcut.problems': '모든 문제를 종류별로 묶어 보기',
  'app.shortcut.specialCharacters': '특수 문자 삽입',
  'app.shortcut.undo': '실행 취소',
  'app.shortcut.redo': '다시 실행',
  'app.shortcut.find': '찾기 및 바꾸기(검색 패널)',
  'app.shortcut.findNext': '다음 찾기',
  'app.shortcut.findPrevious': '이전 찾기',
  'app.shortcut.goToLine': '줄로 이동',
  'app.shortcut.selectNext': '다음 항목도 선택',
  'app.shortcut.toggleComment': '주석 전환',
  'app.shortcut.indent': '들여쓰기',
  'app.shortcut.outdent': '내어쓰기',
  'app.shortcut.indentLine': '줄 들여쓰기',
  'app.shortcut.outdentLine': '줄 내어쓰기',
  'app.shortcut.moveLineUp': '줄 위로 이동',
  'app.shortcut.moveLineDown': '줄 아래로 이동',
  'app.shortcut.fold': '블록 접기',
  'app.shortcut.unfold': '블록 펼치기',
  'app.shortcut.nextProblem': '다음 문제로 이동',
  'app.shortcut.showSuggestions': '추천 목록 보기',
  'app.shortcut.acceptSuggestion': '추천 항목 적용',
  'app.shortcut.dismissSuggestions': '추천 목록 닫기',

  // ─── schema selector ───
  'app.schemaSelector.title': '현재 문서의 스키마 선택',
  'app.schemaSelector.label': '현재 문서의 스키마',
  'app.schemaSelector.placeholder': '스키마...',
  'app.schemaSelector.missing': (name, restoring) =>
    `${name} (${restoring ? '복원 중…' : '불러오지 않음'})`,
  'app.schemaSelector.loadTip':
    '이 문서에 쓸 RELAX NG 스키마 파일(.rng)을 불러옵니다 — 파일을 편집기에 끌어다 놓아도 됩니다',
  'app.schemaSelector.load': '불러오기…',
  'app.schemaSelector.writeTip': (href) =>
    `이 스키마를 문서에 선언합니다: 문서 머리(prolog)에 <?xml-model href="${href}"?>를 씁니다(기존 RELAX NG 선언은 바꿉니다)`,
  'app.schemaSelector.write': '문서에 쓰기',
  'app.schemaSelector.hostTitle': '이 편집기를 넣은 페이지가 제공한 스키마입니다',
  'app.schemaSelector.manageTip': '이 브라우저에 기억된 올린 스키마 — 더 필요 없는 것은 지우세요',
  'app.schemaSelector.manageLabel': (count) => `올린 스키마 관리(${count}개)`,
  'app.schemaSelector.manage': (count) => `올린 스키마(${count})…`,
  'app.schemaSelector.removeTitle': '스키마를 지울까요?',
  'app.schemaSelector.removeMessage': (name, fileName, users) =>
    `"${name}"(${fileName})을(를) 이 브라우저에서 지울까요?` +
    (users > 0
      ? ` 열린 문서 ${users}개가 이 스키마를 사용하며, 파일을 다시 불러올 때까지 정형 여부만 검사합니다.`
      : ' 파일은 언제든 다시 불러올 수 있습니다.'),
  'app.schemaSelector.remove': '지우기',
  'app.schemaSelector.checks': (count) => `검사 ${count}개`,
  'app.schemaSelector.rulesTip': (counts, on) =>
    `이 스키마에는 Schematron 규칙이 들어 있습니다: ${counts}` +
    ` (자세한 내용: 상태 표시줄의 Schematron 개수). 클릭하면 규칙을 ${on ? '끕니다' : '켭니다'}.`,
  'app.schemaSelector.rules': (on) => `스키마 규칙: ${on ? '켜짐' : '꺼짐'}`,

  // ─── uploaded schemas dialog ───
  'app.customSchemas.title': '올린 스키마',
  'app.customSchemas.intro':
    '불러온 스키마는 이 브라우저에 기억됩니다. 더 필요 없는 스키마는 지우세요.',
  'app.customSchemas.empty': '올린 스키마가 없습니다.',
  'app.customSchemas.meta': (fileName, elements, inUse) =>
    `${fileName} · 요소 ${elements}개` + (inUse > 0 ? ` · 열린 문서 ${inUse}개가 사용 중` : ''),
  'app.customSchemas.unrestored': '복원하지 못함',
  'app.customSchemas.removeLabel': (name) => `스키마 ${name} 지우기`,
  'app.customSchemas.remove': '지우기…',

  // ─── Schematron rules control ───
  'app.rulesSelector.activeTip': (counts, title) =>
    `Schematron 규칙: ${counts}${title ? ` — ${title}` : ''}. 클릭하면 규칙을 해제합니다.`,
  'app.rulesSelector.active': (name) => `규칙: ${name} ✕`,
  'app.rulesSelector.detailsTip': '어떤 규칙이 실행되고 어떤 규칙이 왜 건너뛰어지는지',
  'app.rulesSelector.detailsLabel': (counts) => `규칙 상세: ${counts}`,
  'app.rulesSelector.details': '상세',
  'app.rulesSelector.loadTip':
    'Schematron 프로젝트 규칙(.sch)을 불러옵니다 — 스키마 검사에 더해 적용됩니다. 포함(include)되는 파일도 함께 고르세요.',
  'app.rulesSelector.load': '규칙...',

  // ─── tag search panel + XPath search ───
  'app.search.title': '검색',
  'app.search.placeholder': '검색...',
  'app.search.tagTip': '태그 이름으로 검색',
  'app.search.tag': '태그',
  'app.search.attrTip': '속성으로 검색',
  'app.search.attr': '속성',
  'app.search.textTip': '텍스트 내용 검색',
  'app.search.text': '텍스트',
  'app.search.noMatches': '일치하는 항목이 없습니다',
  'app.search.line': (line) => `${line}행`,
  'app.search.limited': '결과는 100건까지만 표시합니다',
  'app.search.count': (count) => `${count}건 일치`,
  'app.xpath.previous': '이전(Shift+Enter)',
  'app.xpath.next': '다음(Enter)',
  'app.xpath.clear': '지우기',
  'app.xpath.more': (count) => `결과 ${count}건 더 있음`,
  'app.xpath.invalidXml': 'XML 문서가 올바르지 않습니다',
  'app.xpath.invalidSyntax': 'XPath 문법이 올바르지 않습니다',
  'app.xpath.invalidExpression': 'XPath 식이 올바르지 않습니다',

  // ─── wrap dialog ───
  'app.wrap.title': '선택 영역을 태그로 감싸기',
  'app.wrap.selected': '선택한 텍스트:',
  'app.wrap.placeholder': '태그 이름을 입력하거나 걸러 보세요...',
  'app.wrap.customHint': 'Enter를 누르면 직접 입력한 태그로 감쌉니다:',

  // ─── SchemaIntake.tsx ───
  'app.intake.fileInput': '스키마 파일',
  'app.intake.rulesLoaded': (name, counts) => `규칙을 불러왔습니다: ${name} — ${counts}`,
  'app.intake.schemaLoaded': (name, elements, files, rules, appliedTo) =>
    `스키마를 불러왔습니다: ${name} — 요소 ${elements}개` +
    (files ? ` (파일 ${files}개)` : '') +
    (rules !== null ? `, 내장 Schematron: ${rules}` : '') +
    (appliedTo > 1 ? ` · 열린 문서 ${appliedTo}개에 적용` : ''),
  'app.intake.declaredNotLoaded': (fileName, schemaName) =>
    `${fileName}은(는) 스키마 "${schemaName}.rng"를 선언하지만 이 스키마를 아직 불러오지 않아 정형 여부만 검사합니다. 스키마 목록 옆의 "불러오기…"를 누르세요(또는 .rng 파일을 여기에 끌어다 놓으세요).`,
};
