"""DRF feature endpoint package with compatibility exports."""

from . import common, images, payments, pricing, reviews, webhooks
from .common import *  # noqa: F401,F403
from .images import *  # noqa: F401,F403
from .payments import *  # noqa: F401,F403
from .pricing import *  # noqa: F401,F403
from .reviews import *  # noqa: F401,F403
from .webhooks import *  # noqa: F401,F403


def __getattr__(name):
    """Resolve private historical helpers from their canonical module."""
    for module in (common, images, reviews, pricing, payments, webhooks):
        if hasattr(module, name):
            return getattr(module, name)
    raise AttributeError(name)
