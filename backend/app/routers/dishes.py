from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import DishLog, User
from app.schemas import DishLogCreate, DishLogOut, DishOverviewResponse, MealType, UserSummary
from app.services.dishes import get_dish_overview, list_dish_logs

router = APIRouter(prefix="/api/dishes", tags=["dishes"])


def _local_today() -> date:
    return datetime.now(get_settings().zoneinfo).date()


@router.get("/overview", response_model=DishOverviewResponse)
def dish_overview(db: Session = Depends(get_db)) -> DishOverviewResponse:
    return get_dish_overview(db, today=_local_today())


@router.get("/logs", response_model=list[DishLogOut])
def dish_logs(
    meal_type: Optional[MealType] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    db: Session = Depends(get_db),
) -> list[DishLogOut]:
    return list_dish_logs(
        db,
        meal_type=meal_type,
        limit=limit,
        start_date=start_date,
        end_date=end_date,
    )


@router.post("/logs", response_model=DishLogOut, status_code=status.HTTP_201_CREATED)
def create_dish_log(payload: DishLogCreate, db: Session = Depends(get_db)) -> DishLogOut:
    user = db.get(User, payload.user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    clean_note = payload.note.strip() if payload.note else None
    if clean_note == "":
        clean_note = None

    # Enforce at most one person per (wash_date, meal_type)
    db.execute(
        delete(DishLog).where(
            DishLog.wash_date == payload.wash_date,
            DishLog.meal_type == payload.meal_type,
        )
    )

    log = DishLog(
        user_id=user.id,
        wash_date=payload.wash_date,
        meal_type=payload.meal_type,
        note=clean_note,
    )
    db.add(log)
    db.commit()
    db.refresh(log)

    return DishLogOut(
        id=log.id,
        user=UserSummary.model_validate(user),
        wash_date=log.wash_date,
        meal_type=log.meal_type,  # type: ignore[arg-type]
        note=log.note,
        created_at=log.created_at,
    )


@router.delete("/logs/{log_id}")
def delete_dish_log(log_id: int, db: Session = Depends(get_db)) -> dict[str, bool]:
    log = db.get(DishLog, log_id)
    if log is None:
        raise HTTPException(status_code=404, detail="Dish log not found")
    db.delete(log)
    db.commit()
    return {"deleted": True}
