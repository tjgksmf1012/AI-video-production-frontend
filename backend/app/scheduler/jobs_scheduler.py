"""입시일정 기반 자동 트리거(D-n) 및 예약 배포 스케줄러 (A5 담당)"""

import logging

logger = logging.getLogger(__name__)


def check_auto_triggers() -> None:
    """TODO(A5): 기준일 D-n 도래 활성 트리거 조회 후 content_requests 자동 생성"""
    logger.info("Checking admission schedule auto-triggers...")


def process_scheduled_publications() -> None:
    """TODO(A5): scheduled_at <= now 인 SCHEDULED 배포 건을 실행"""
    logger.info("Processing scheduled publications...")
