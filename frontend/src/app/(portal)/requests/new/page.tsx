export default function NewRequestPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">S03. 콘텐츠 요청 등록</h1>
      <p className="text-sm text-slate-500">
        16:9 · 15/20/30초 홍보쇼츠 제작 요청 폼 — 조건부 대본(글자수 카운터), 참고 이미지 Presigned 업로드(최대 3장), TTS 미리듣기, 자막 프리뷰, AI 생성 표기, 임시저장/제출 (C3 구현)
      </p>
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-sm text-slate-500">
        TODO(C3): React Hook Form + Zod 기반 요청 폼 구현 예정
      </div>
    </div>
  );
}
