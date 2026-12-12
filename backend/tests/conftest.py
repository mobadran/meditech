import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.db import Base, get_db
import app.models  # noqa: F401
from app.main import app


@pytest.fixture
def client():
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set TEST_DATABASE_URL to an isolated PostgreSQL test database")
    if "test" not in url.rsplit("/", 1)[-1].lower():
        pytest.fail("Refusing to reset a database whose name does not include 'test'")
    engine = create_engine(url, pool_pre_ping=True)
    previous_ai_provider = get_settings().ai_provider
    get_settings().app_env = "development"
    get_settings().ai_provider = "mock"
    get_settings().admin_bootstrap_token = "test-bootstrap-token"
    get_settings().session_token_pepper = "integration-test-pepper"
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)

    def override_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    get_settings().ai_provider = previous_ai_provider
    get_settings().admin_bootstrap_token = ""
    get_settings().session_token_pepper = ""
    Base.metadata.drop_all(engine)
    engine.dispose()

