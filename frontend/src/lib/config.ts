/**
 * 실사용 기본값은 false(프로덕션 모드).
 * 개발자 테스트 목적일 때만 NEXT_PUBLIC_DEMO_MODE=true로 활성화합니다.
 */
export const IS_DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

export const PORTAL_META = {
  universityName: "충남도립대학교",
  departmentName: "입학홍보처",
  address: "충청남도 청양군 청양읍 학사길 55",
  phone: "041-635-6600",
  version: "v1.0",
} as const;
