/** Korean messages: files (v0.10.1). Glossary: ../ko.ts. */
import type { Translation } from '../messages';
import type { filesEn } from '../en/files';

export const filesKo: Translation<typeof filesEn> = {
  // ─── shared dialog buttons ───
  'files.dialog.ok': '확인',
  'files.dialog.cancel': '취소',
  'files.dialog.appName': 'oXide TEI 편집기',

  // ─── file explorer ───
  'files.explorer.title': '탐색기',
  'files.explorer.openFailed': (name, reason) => `${name}을(를) 열지 못했습니다: ${reason}`,
  'files.explorer.readFailed': (name, reason) => `${name}을(를) 읽지 못했습니다: ${reason}`,
  'files.explorer.openFileFailed': (reason) => `파일을 열지 못했습니다: ${reason}`,
  'files.explorer.menuOpen': '열기',
  'files.explorer.menuUseAsSchema': '스키마로 사용',
  'files.explorer.menuCopyPath': '경로 복사',
  'files.explorer.menuCopyName': '이름 복사',
  'files.explorer.getStarted': '파일을 열어 시작하세요',
  'files.explorer.foldersHint': '프로젝트 폴더는 Chrome과 Edge 브라우저에서 열 수 있습니다',
  'files.explorer.welcome': '프로젝트나 파일 열기',
  'files.explorer.welcomeHint': '프로젝트 폴더를 골라 여러 파일을 둘러보거나, 문서 하나를 여세요',
  'files.explorer.openProject': '프로젝트 열기',
  'files.explorer.openFile': '파일 열기',
  'files.explorer.loading': '불러오는 중...',
  'files.explorer.refreshLabel': '파일 목록 새로 고침',
  'files.explorer.refresh': '새로 고침',
  'files.explorer.closeLabel': '프로젝트 닫기',
  'files.explorer.closeTitle': '프로젝트 닫기',
  'files.explorer.treeLabel': (name) => `${name ?? '프로젝트'}의 파일`,
  'files.explorer.noFiles': 'XML 파일이 없습니다',

  // ─── new document ───
  'files.newDoc.title': '새 TEI 문서',
  'files.newDoc.create': '만들기',
  'files.template.minimal.name': '최소',
  'files.template.minimal.description': '필수 요소만 갖춘 가장 간단한 TEI 문서',
  'files.template.letter.name': '편지',
  'files.template.letter.description': '머리말(opener), 본문, 맺음말(closer)을 갖춘 서신 템플릿',
  'files.template.drama.name': '희곡',
  'files.template.drama.description': '등장인물 목록, 막, 장으로 이루어진 희곡 텍스트',
  'files.template.prose.name': '산문',
  'files.template.prose.description': '장과 문단으로 이루어진 산문 텍스트',
  'files.template.verse.name': '운문',
  'files.template.verse.description': '연(lg)과 번호를 매긴 행(l)으로 이루어진 시',

  // ─── autosave recovery ───
  'files.recovery.title': (count) => (count > 1 ? `문서 ${count}개 복구` : '문서 복구'),
  'files.recovery.message': (count, list) =>
    `저장하지 않은 채 자동 저장된 문서 ${count}개를 찾았습니다: ${list}. 새 탭으로 복구할까요? 버리기를 누르면 자동 저장된 사본을 삭제합니다. 이 창을 그냥 닫으면 다음에 다시 묻습니다.`,
  'files.recovery.untitled': '제목 없음',
  'files.recovery.recover': '복구',
  'files.recovery.discard': '버리기',

  // ─── saving, opening, dropping ───
  'files.save.downloaded': (name) => `${name}을(를) 내려받았습니다 — 다운로드 폴더를 확인하세요`,
  'files.save.saved': (name) => `${name}을(를) 저장했습니다`,
  'files.save.savedAs': (name) => `${name}(으)로 저장했습니다`,
  'files.save.savedPending': (name) =>
    `${name}을(를) 저장했습니다 — 저장하는 동안 고친 내용은 아직 저장되지 않았습니다`,
  'files.save.savedAsPending': (name) =>
    `${name}(으)로 저장했습니다 — 저장하는 동안 고친 내용은 아직 저장되지 않았습니다`,
  'files.save.failed': (reason) => `저장하지 못했습니다: ${reason}`,
  'files.drop.opened': (name) => `${name}을(를) 열었습니다`,
  'files.drop.openedCount': (count) => `파일 ${count}개를 열었습니다`,
  'files.drop.openFailed': (name) => `${name}을(를) 열지 못했습니다`,
  'files.drop.skipped': (count) => `XML이 아닌 파일 ${count}개를 건너뛰었습니다`,
  'files.picker.xmlFiles': 'XML 파일',
  'files.picker.noFolders':
    '폴더 열기는 Chrome이나 Edge 브라우저에서만 됩니다. Firefox나 Safari에서도 XML 파일은 하나씩 열 수 있습니다.',

  // ─── project folder ───
  'files.workspace.openFailed': (reason) => `폴더를 열지 못했습니다: ${reason}`,
  'files.workspace.readFailed': (name, reason) => `폴더 "${name}"을(를) 읽지 못했습니다: ${reason}`,
  'files.workspace.refreshFailed': (reason) => `파일 트리를 새로 고치지 못했습니다: ${reason}`,
  'files.tree.unreadable': (count, names) => `폴더 ${count}개를 읽지 못했습니다(${names})`,
  'files.tree.tooDeep': (count, names) =>
    `폴더 ${count}개는 너무 깊이 들어 있어 살펴보지 않았습니다(${names})`,
  'files.tree.incomplete': (parts) =>
    `파일 트리가 완전하지 않습니다: ${parts}. 그 안의 파일은 표시되지 않고 검사되지도 않습니다.`,

  // ─── stored schemas ───
  'files.storedSchema.tooLarge': (name) =>
    `${name}은(는) 너무 커서 이 브라우저에 기억해 둘 수 없습니다 — 지금은 불러와 있지만, 페이지를 새로 고친 뒤에는 파일을 다시 불러와야 합니다.`,
  'files.storedSchema.storageFailed': (name) =>
    `${name}을(를) 이 브라우저 저장소에 저장하지 못했습니다 — 지금은 불러와 있지만, 페이지를 새로 고친 뒤에는 파일을 다시 불러와야 합니다.`,
  'files.storedSchema.evicted': (max, list, count) =>
    `올린 스키마는 ${max}개까지만 기억합니다: ${list} — 이 ${count}개를 이 브라우저 저장소에서 지웠습니다. 페이지를 새로 고치기 전까지는 계속 불러와 있습니다.`,
  'files.storedSchema.builtinFailed': (name) =>
    `${name} 스키마를 불러오지 못했습니다. 이 스키마를 쓰는 문서는 스키마를 불러올 때까지 정형성만 검사합니다 — 다시 시도하려면 상태 표시줄의 스키마 경고를 클릭하세요.`,
  'files.storedSchema.needsIncludes':
    '함께 저장되지 않은 다른 파일을 불러옵니다(이전 버전에서 저장됨) — 파일들을 함께 다시 불러오세요.',
  'files.storedSchema.includeError':
    '불러오는 파일들이 더 이상 서로 맞지 않습니다 — 파일들을 다시 불러오세요.',
  'files.storedSchema.unreadable': '저장된 사본을 RELAX NG 스키마로 읽을 수 없습니다.',

  // ─── insert dialogs (shared) ───
  'files.insert.close': '닫기',
  'files.insert.insert': '삽입',

  // ─── special-character palette ───
  'files.palette.title': '특수 문자 삽입',
  'files.palette.searchPlaceholder': '검색: macron, dot below, U+0101…',
  'files.palette.searchLabel': '영문 이름이나 코드 포인트로 문자 검색',
  'files.palette.groupLabel': '문자 그룹',
  'files.palette.allGroups': '모든 그룹',
  'files.palette.asReference': '문자 참조(&#x…;)로 삽입',
  'files.palette.listLabel': '문자 목록',
  'files.palette.noMatch': (query) => `“${query}”에 맞는 문자가 없습니다.`,
  'files.palette.hint': (count) => `${count}개 · ↑↓ 선택 · Enter 삽입 · Esc 닫기`,
  'files.charGroup.indicTransliteration': '인도 문자 전사',
  'files.charGroup.semiticTransliteration': '셈 문자 전사',
  'files.charGroup.latinLetters': '라틴 문자',
  'files.charGroup.combiningMarks': '결합 부호',
  'files.charGroup.punctuation': '문장 부호',
  'files.charGroup.editorialSigns': '편집 기호',
  'files.charGroup.spacesAndJoiners': '공백과 연결 문자',
  'files.charGroup.indicPunctuation': '인도 문장 부호',
  'files.charGroup.eastAsianPunctuation': '동아시아 문장 부호',
  'files.charGroup.greek': '그리스 문자',

  // ─── snippets ───
  'files.snippets.title': '스니펫',
  'files.snippets.editTitle': '스니펫 편집',
  'files.snippets.newTitle': '새 스니펫',
  'files.snippets.readFailed':
    '내 스니펫을 읽지 못했습니다: 브라우저 저장소를 쓸 수 없습니다. 기본 제공 스니펫은 그대로 쓸 수 있습니다.',
  'files.snippets.saved': (name) => `“${name}”을(를) 저장했습니다.`,
  'files.snippets.deleted': (name) => `“${name}”을(를) 삭제했습니다.`,
  'files.snippets.search': '스니펫 검색',
  'files.snippets.new': '새로 만들기…',
  'files.snippets.builtIn': '기본 제공',
  'files.snippets.noMatch': (query) => `“${query}”에 맞는 스니펫이 없습니다.`,
  'files.snippets.textOf': (name) => `${name}의 텍스트`,
  'files.snippets.hint': '${cursor} 자리에 커서가 놓이고, ${selection}은 선택한 텍스트로 바뀝니다.',
  'files.snippets.edit': '편집…',
  'files.snippets.delete': '삭제…',
  'files.snippets.copy': '복사…',
  'files.snippets.copyName': (name) => `${name} (사본)`,
  'files.snippets.name': '이름',
  'files.snippets.text': '텍스트',
  'files.snippets.save': '저장',
  'files.snippets.deleteLabel': '스니펫 삭제',
  'files.snippets.deleteQuestion': (name) =>
    `스니펫 “${name}”을(를) 삭제할까요? 되돌릴 수 없습니다.`,
  'files.snippets.keep': '유지',
  'files.snippets.deleteConfirm': '삭제',
  'files.snippets.problem.emptyName': '스니펫 이름을 입력하세요.',
  'files.snippets.problem.tooLarge': (maxName, maxBody) =>
    `스니펫이 너무 큽니다(이름은 ${maxName}자, 텍스트는 ${maxBody.toLocaleString('ko')}자까지).`,
  'files.snippets.problem.tooMany': (max) =>
    `스니펫이 이미 ${max}개입니다 — 먼저 하나를 삭제하세요.`,
  'files.snippets.problem.notFound': '그 스니펫은 더 이상 없습니다(다른 탭에서 삭제했나요?).',
  'files.snippets.problem.storage':
    '스니펫을 저장하지 못했습니다: 브라우저 저장소를 쓸 수 없습니다(사생활 보호 모드이거나 저장소가 가득 찼습니다).',
  'files.snippet.div': '제목이 있는 구획 (div / head)',
  'files.snippet.lg': '운문 연 (lg / l)',
  'files.snippet.note': '주석 (note)',
  'files.snippet.choiceSic': '교정 (choice / sic / corr)',
  'files.snippet.choiceAbbr': '약어 (choice / abbr / expan)',
  'files.snippet.namePerson': '참조가 있는 인명 (name type="person")',
  'files.snippet.gap': '누락 — 판독 불가 (gap)',
  'files.snippet.pb': '쪽 나눔 (pb)',

  // ─── AI demo panel ───
  'files.ai.quickActions': '빠른 작업:',
  'files.ai.title': 'TEI 도우미',
  'files.ai.demo': '데모',
  'files.ai.clear': '대화 기록 지우기',
  'files.ai.demoNotice':
    '데모 전용 — 답변은 미리 준비된 예시이며 AI 모델이 만든 것이 아닙니다. 입력한 내용은 어디에도 보내지 않으며, 여기서는 문서를 바꾸지 않습니다.',
  'files.ai.welcome': 'TEI 인코딩 도우미가 어떤 모습일지 보여 주는 패널입니다.',
  'files.ai.welcomeHint': '질문을 입력하거나 빠른 작업을 눌러 예시 답변을 보세요.',
  'files.ai.loadOlder': (count) => `↑ 이전 메시지 ${count}개 불러오기`,
  'files.ai.loadOlderLabel': (count) => `이전 메시지 ${count}개 불러오기`,
  'files.ai.hidden': (count) => `(${count}개 숨김)`,
  'files.ai.send': '메시지 보내기 (Enter)',
  'files.ai.unknownError': '알 수 없는 오류',

  // ─── notifications, updates ───
  'files.toast.region': '알림',
  'files.toast.dismiss': '알림 닫기',
  'files.update.waiting':
    'oXide 새 버전이 준비되었습니다. 작업을 저장한 뒤 새로 고쳐 업데이트하세요.',
  'files.update.activatedElsewhere':
    '다른 탭에서 oXide가 업데이트되었습니다. 작업을 저장한 뒤 이 탭을 새로 고쳐 새 버전을 사용하세요.',
  'files.update.reload': '새로 고침',
};
