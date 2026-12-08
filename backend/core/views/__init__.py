"""Django view package with compatibility exports for existing callers."""

from . import auth, common, dashboard, public, seeker
from .auth import *  # noqa: F401,F403
from .common import *  # noqa: F401,F403
from .dashboard import *  # noqa: F401,F403
from .public import *  # noqa: F401,F403
from .seeker import *  # noqa: F401,F403


def __getattr__(name):
    """Resolve private historical helpers from their canonical module."""
    for module in (common, auth, public, seeker, dashboard):
        if hasattr(module, name):
            return getattr(module, name)
    raise AttributeError(name)
