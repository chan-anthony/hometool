from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import LaundryRequest
from app.schemas import (
    LaundryCalendarResponse,
    LaundryDayOut,
    LaundryHistoryItem,
    LaundryMarkWashedRequest,
    LaundryRequestCreate,
)
from app.services.laundry import (
    create_laundry_request,
    get_laundry_calendar,
    get_laundry_day,
    list_laundry_history,
    mark_laundry_washed,
)

router = APIRouter(prefix="/api/laundry", tags=["laundry"])


def _local_today() -> date:
    return datetime.now(get_settings().zoneinfo).date()


@router.get("/calendar", response_model=LaundryCalendarResponse)
def laundry_calendar(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
) -> LaundryCalendarResponse:
    today = _local_today()
    if start_date is None:
        start_date = today.replace(day=1)
    if end_date is None:
        # End of the start_date's month
        next_month = (start_date.replace(day=28) + timedelta(days=4)).replace(day=1)
        end_date = next_month - timedelta(days=1)

    if end_date < start_date:
        raise HTTPException(status_code=400, detail="end_date must be >= start_date")
    if (end_date - start_date).days > 120:
        raise HTTPException(status_code=400, detail="Date range cannot exceed 120 days")

    return get_laundry_calendar(db, start_date, end_date)


@router.get("/day/{target_date}", response_model=LaundryDayOut)
def laundry_day(target_date: date, db: Session = Depends(get_db)) -> LaundryDayOut:
    return get_laundry_day(db, target_date)


@router.post("/requests", response_model=LaundryDayOut, status_code=status.HTTP_201_CREATED)
def add_laundry_request(
    payload: LaundryRequestCreate, db: Session = Depends(get_db)
) -> LaundryDayOut:
    try:
        create_laundry_request(db, payload.user_id, payload.target_date)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return get_laundry_day(db, payload.target_date)


@router.delete("/requests/{request_id}", response_model=LaundryDayOut)
def cancel_laundry_request(request_id: int, db: Session = Depends(get_db)) -> LaundryDayOut:
    req = db.get(LaundryRequest, request_id)
    if req is None or req.status == "cancelled":
        raise HTTPException(status_code=404, detail="Laundry request not found")
    if req.status == "washed":
        raise HTTPException(
            status_code=409,
            detail="Cannot cancel a washed record directly; use unwash first",
        )
    target_date = req.target_date
    req.status = "cancelled"
    db.commit()
    return get_laundry_day(db, target_date)


@router.post("/mark-washed", response_model=LaundryDayOut)
def mark_washed(payload: LaundryMarkWashedRequest, db: Session = Depends(get_db)) -> LaundryDayOut:
    try:
        mark_laundry_washed(db, payload.user_id, payload.target_date)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return get_laundry_day(db, payload.target_date)


@router.post("/requests/{request_id}/unwash", response_model=LaundryDayOut)
def unwash_laundry_request(request_id: int, db: Session = Depends(get_db)) -> LaundryDayOut:
    req = db.get(LaundryRequest, request_id)
    if req is None or req.status != "washed":
        raise HTTPException(status_code=404, detail="Washed laundry record not found")
    target_date = req.target_date
    # Past dates should not keep a leftover active booking after undoing washed status
    req.status = "cancelled" if target_date < _local_today() else "active"
    req.washed_at = None
    db.commit()
    return get_laundry_day(db, target_date)


@router.get("/history", response_model=list[LaundryHistoryItem])
def laundry_history(
    limit: int = Query(default=30, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[LaundryHistoryItem]:
    return list_laundry_history(db, limit=limit)
