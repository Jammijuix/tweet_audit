"""Give an existing account access to the admin dashboard.

Usage: python -m scr.make_admin you@example.com     (uses DATABASE_URL from .env)
"""
import sys

from sqlalchemy import update

from scr.db import User, session


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    email = sys.argv[1].strip().lower()
    with session() as db:
        found = db.execute(update(User).where(User.email == email).values(is_admin=True)).rowcount
        db.commit()
    print(f"{email} is now an admin." if found else f"No account uses {email}. Sign up in the app first.")
    sys.exit(0 if found else 1)


if __name__ == "__main__":
    main()
