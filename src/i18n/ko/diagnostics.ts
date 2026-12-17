/** Korean messages: diagnostics (v0.10.1). Glossary: ../ko.ts. */
import type { Translation } from '../messages';
import type { diagnosticsEn } from '../en/diagnostics';

export const diagnosticsKo: Translation<typeof diagnosticsEn> = {
  'diag.anyElement': '임의의 요소',
  'diag.more': (count) => `… (외 ${count}개)`,

  'diag.badTextValue': (value, element) =>
    `"${value}"은(는) <${element}>의 값으로 유효하지 않습니다`,
  'diag.textNotAllowed': (element) => `<${element}> 안에는 텍스트를 쓸 수 없습니다`,
  'diag.incompleteMissing': (element, missing) =>
    `<${element}>이(가) 완전하지 않습니다: ${missing}이(가) 빠졌습니다`,
  'diag.incomplete': (element) => `<${element}>이(가) 완전하지 않습니다: 필수 내용이 빠졌습니다`,
  'diag.unknownElement': (element) => `알 수 없는 요소 <${element}>`,
  'diag.notAllowedYet': (element) => `<${element}>은(는) 아직 이 위치에 올 수 없습니다`,
  'diag.notAllowedIn': (element, parent) =>
    `<${element}>은(는) <${parent}> 안의 이 위치에 올 수 없습니다`,
  'diag.notAllowedAsRoot': (element) => `<${element}>은(는) 문서 요소(루트)로 쓸 수 없습니다`,
  'diag.expected': (expected) => `; 올 수 있는 것: ${expected}`,
  'diag.wrongNamespace': (element) => `<${element}>의 네임스페이스가 이 스키마와 맞지 않습니다`,
  'diag.attributeNotAllowed': (attribute, element) =>
    `<${element}>에는 "${attribute}" 속성을 쓸 수 없습니다`,
  'diag.badAttributeValue': (value, attribute, element) =>
    `<${element}>의 "${attribute}" 속성 값 "${value}"이(가) 유효하지 않습니다.`,
  'diag.allowedValues': (values) => ` 허용 값: ${values}`,
  'diag.missingAttributes': (element, _count, names) =>
    `<${element}>에 필수 속성이 없습니다: ${names}`,
  'diag.duplicateId': (kind, id) =>
    `${kind} "${id}"이(가) 중복됩니다 — ID는 문서 안에서 유일해야 합니다`,
  'diag.danglingIdref': (token, attribute, element) =>
    `<${element}>의 "${attribute}" 속성에 있는 "${token}"이(가) 문서의 어떤 ID도 가리키지 않습니다`,
  'diag.badPercent': (token, attribute, element) =>
    `<${element}>의 "${attribute}" 속성에 있는 "${token}"에서 "%" 뒤에 16진수 두 자리가 없습니다`,
  'diag.twoHashes': (token, attribute, element) =>
    `<${element}>의 "${attribute}" 속성에 있는 "${token}"에 "#"이 두 개 이상 있습니다`,
  'diag.danglingPointer': (token, attribute, element) =>
    `<${element}>의 "${attribute}" 속성에 있는 "${token}"이(가) 이 문서의 어떤 xml:id도 가리키지 않습니다`,
  'diag.truncated': (count) =>
    `처음 ${count}개의 문제만 표시합니다 — 이 위치부터 문제가 더 있습니다. 이 문제들을 고치면 나머지가 표시됩니다.`,

  'diag.badTagStart': '"<" 뒤에 올 수 없는 문자가 있습니다',
  'diag.orphanClosingTag': (element) => `여는 태그가 없는 닫는 태그 </${element}>`,
  'diag.unclosedTag': (element) => `닫히지 않은 태그 <${element}>`,
  'diag.closingTagMismatch': (expected, found) =>
    `</${expected}>이(가) 와야 하는데 </${found}>이(가) 있습니다`,
  'diag.notWellFormed': 'XML이 정형(well-formed)이 아닙니다',
  'diag.requiresChild': (element, child) =>
    `<${element}>에는 자식 요소 <${child}>이(가) 있어야 합니다`,
  'diag.notAllowedInside': (element, parent) =>
    `<${element}>은(는) <${parent}> 안에 올 수 없습니다`,
  'diag.unknownAttribute': (attribute, element) => `<${element}>의 알 수 없는 속성 "${attribute}"`,
  'diag.badAttributeValueBasic': (value, attribute, allowed) =>
    `@${attribute}의 값 "${value}"이(가) 유효하지 않습니다. 허용 값: ${allowed}`,
  'diag.missingAttribute': (attribute, element) =>
    `<${element}>에 필수 속성 "${attribute}"이(가) 없습니다`,
  'diag.selfClosingNeedsChildren': (element, children) =>
    `<${element}/>은(는) 빈 태그로 닫혀 있지만 자식 요소가 필요합니다: ${children}`,
  'diag.shouldBeEmpty': (element) => `<${element}>은(는) 비어 있어야 하는데 자식 요소가 있습니다`,
  'diag.choiceViolation': (element, other, parent) =>
    `<${parent}> 안에서 <${element}>은(는) <${other}>와(과) 함께 쓸 수 없습니다 (선택 위반)`,
  'diag.minOccurs': (element, count, parent) =>
    `<${parent}> 안에 <${element}>이(가) ${count}번 이상 있어야 합니다`,
  'diag.maxOccurs': (element, count, parent) =>
    `<${parent}> 안에 <${element}>은(는) ${count}번까지만 올 수 있습니다`,
  'diag.entitiesNotExpandedHere': (entities) =>
    `제한된 검사: 엔티티 ${entities}을(를) 여기서 펼칠 수 없습니다(문서 밖에서 선언되었거나 마크업을 포함) — 문서는 스키마가 아니라 정형성만 검사했습니다`,
  'diag.entityNotExpandedHere': (entities) =>
    `제한된 검사: 엔티티 ${entities}을(를) 여기서 펼칠 수 없습니다(문서 밖에서 선언되었거나 마크업을 포함) — 문서는 스키마가 아니라 정형성만 검사했습니다`,
  'diag.entitiesNotExpandedBasic': (entities) =>
    `제한된 검사: 이 스키마의 기본 검사는 엔티티 ${entities}을(를) 펼치지 않습니다 — 문서는 스키마가 아니라 정형성만 검사했습니다`,
  'diag.entityNotExpandedBasic': (entities) =>
    `제한된 검사: 이 스키마의 기본 검사는 엔티티 ${entities}을(를) 펼치지 않습니다 — 문서는 스키마가 아니라 정형성만 검사했습니다`,

  'diag.customSchemaNotLoaded': (name) =>
    `스키마 "${name}.rng"을(를) 불러오지 않았습니다 — 정형성만 검사했습니다`,
  'diag.builtinSchemaNotLoaded': (name) =>
    `스키마 "${name}"을(를) 불러올 수 없었습니다 — 정형성만 검사했습니다`,
  'diag.fileUnreadable': (detail) => `파일을 읽을 수 없습니다: ${detail}`,

  'diag.schematronSkipped': (count, ruleSet, reason) =>
    `[Schematron] “${ruleSet}”의 검사 ${count}개를 이 문서에서 평가할 수 없었습니다: ${reason}`,

  'cm.find': '찾기',
  'cm.replace': '바꾸기',
  'cm.next': '다음',
  'cm.previous': '이전',
  'cm.all': '모두',
  'cm.matchCase': '대소문자 구분',
  'cm.regexp': '정규식',
  'cm.byWord': '단어 단위',
  'cm.replaceOne': '바꾸기',
  'cm.replaceAll': '모두 바꾸기',
  'cm.close': '닫기',
  'cm.currentMatch': '현재 일치 항목',
  'cm.onLine': '줄',
  'cm.replacedMatches': '일치 항목 $개를 바꿨습니다',
  'cm.replacedMatchOnLine': '$번째 줄의 일치 항목을 바꿨습니다',
  'cm.goToLine': '줄로 이동',
  'cm.go': '이동',
  'cm.selectionDeleted': '선택 영역을 삭제했습니다',
  'cm.diagnostics': '진단',
  'cm.noDiagnostics': '진단 없음',
  'cm.completions': '자동 완성',
  'cm.controlCharacter': '제어 문자',
  'cm.foldedCode': '접힌 코드',
  'cm.unfold': '펼치기',
  'cm.foldLine': '줄 접기',
  'cm.unfoldLine': '줄 펼치기',
  'cm.foldedLines': '접힌 줄',
  'cm.unfoldedLines': '펼친 줄',
  'cm.to': '까지',
};
