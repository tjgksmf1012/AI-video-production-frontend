"use client";

/**
 * S03 새 영상 만들기 화면(`/requests/new`)의 클라이언트 페이지 엔트리.
 *
 * - `RequestStudio`를 `existing` 없이 마운트해 신규 작성 모드(1단계 기본 정보 →
 *   2단계 소재·규격 설정 → 3단계 AI 시안 선택 및 제작 요청)로 진입한다.
 * - URL 쿼리 파라미터:
 *   - `?duplicate=<id>`: 목록/상세에서 기존 요청 복제 시 초기값만 복사해 띄우며,
 *     사용자가 실제로 저장·제출하기 전까지 서버에 유령 DRAFT가 생성되지 않도록 보호한다.
 * - 권한 제어(`createRequest`) 및 학과 기본값 설정은 내부 `RequestStudio`에서 역할별로 처리한다.
 */
import { RequestStudio } from "@/components/requests/request-studio";

/** 신규 영상 제작 요청 스튜디오 페이지 */
export default function NewRequestPage() {
  return <RequestStudio />;
}
