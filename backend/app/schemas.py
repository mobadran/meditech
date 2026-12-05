from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class Credentials(BaseModel):
    username: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=10, max_length=256)


class PatientRegistration(Credentials):
    national_id: str = Field(min_length=1, max_length=64)
    full_name: str | None = Field(default=None, max_length=200)


class TemporaryPatient(BaseModel):
    national_id: str = Field(min_length=1, max_length=64)
    full_name: str | None = Field(default=None, max_length=200)


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    type: str
    username: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=12, max_length=256)


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=40)
    email: EmailStr | None = None
    address: str | None = Field(default=None, max_length=400)


class AccessGrant(BaseModel):
    level: str


class AccessDecision(BaseModel):
    decision: str
    level: str | None = None


class VisitCreate(BaseModel):
    occurred_at: datetime
    reason: str | None = Field(default=None, max_length=500)
    notes: str | None = None


class ClinicalRecordCreate(BaseModel):
    kind: str
    data: dict


class ResultCreate(BaseModel):
    result_type: str
    result_kind: str
    test_name: str
    reported_at: datetime
    measured_value: str | None = None
    unit: str | None = None
    reference_range: str | None = None
    abnormality: str | None = None
    narrative: str | None = None
    visit_id: UUID | None = None


class ChatMessage(BaseModel):
    content: str = Field(min_length=1, max_length=12000)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)

