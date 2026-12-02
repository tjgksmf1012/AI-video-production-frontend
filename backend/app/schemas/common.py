from pydantic import BaseModel


class PaginatedResponse[T](BaseModel):
    items: list[T]
    page: int
    size: int
    total_elements: int
    total_pages: int


class MessageResponse(BaseModel):
    message: str
