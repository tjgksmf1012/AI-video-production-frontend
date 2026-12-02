export default function AdminSettingsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">
        S08. 시스템 설정 (관리자 전용)
      </h1>
      <p className="text-sm text-slate-500">
        탭 1: 사용자 관리(CRUD · 5회 잠금 해제 · 비밀번호 초기화) / 탭 2: 입시일정 마스터 CRUD / 탭 3: 권한 매트릭스 · AI 비용 상한·집계 · AI 기본법 워터마크 정책 · 감사로그 (C7 구현)
      </p>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
        TODO(C7): 관리자 3개 탭 설정 화면 구현 예정
      </div>
    </div>
  );
}
