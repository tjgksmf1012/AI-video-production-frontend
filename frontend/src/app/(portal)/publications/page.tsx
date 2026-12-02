export default function PublicationsPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">S07. 배포 관리</h1>
      <p className="text-sm text-slate-500">
        승인 완료(PUBLISH_PENDING) 목록, 홈페이지 게시용 URL 발행·복사, MP4 다운로드, 즉시/예약 배포, 배포 이력·취소·CSV 내보내기 (YouTube·Instagram은 2차 예정 비활성 표기) (C7 구현)
      </p>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
        TODO(C7): 배포대기 목록 + 배포 실행 패널 + 배포 이력 테이블 구현 예정
      </div>
    </div>
  );
}
