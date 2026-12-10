import json
import os
import re
import tempfile
import time
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch
from types import SimpleNamespace

import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from django.core import mail
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from django.test.client import MULTIPART_CONTENT, encode_multipart
from django.utils import timezone

from ..models import Accommodation, Booking, BookingExtension, EmailChangeRequest, Inquiry, Notification, Payment, PaymentReceipt, PaymentSchedule, PaymentWebhookEvent, PropertyImage, RentalPricing, Review, Room, SeekerPreference, StaffAssignment, StaffPermission, User, IdentityVerification, OwnerApplication, PropertyRemovalRequest, PropertyReactivationRequest, AdminDecisionLog, DocumentAccessLog
from ..rental import add_months, create_move_in_payment
from ..views import _distance_to_minglanilla_boundary_meters, point_in_minglanilla, snap_to_minglanilla

