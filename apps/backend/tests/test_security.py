from app.core.security import hash_password, verify_password


def test_password_hash_verifies_only_the_original_password() -> None:
    hashed = hash_password("correct-horse-battery")

    assert hashed != "correct-horse-battery"
    assert verify_password("correct-horse-battery", hashed)
    assert not verify_password("incorrect-password", hashed)
