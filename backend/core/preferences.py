"""Seeker preferences and personal suitability scoring.

The scoring is intentionally transparent: each accommodation receives four
weighted components (budget, location, category/capacity, amenities & rules)
and the property card can surface the resulting 0-100% match.
"""

import math

MINGLANILLA_BARANGAYS = (
    "Cadulawan",
    "Calajo-an",
    "Camp 7",
    "Camp 8",
    "Cuanos",
    "Guindaruhan",
    "Linao",
    "Manduang",
    "Pakigne",
    "Poblacion Ward I",
    "Poblacion Ward II",
    "Poblacion Ward III",
    "Poblacion Ward IV",
    "Tubod",
    "Tulay",
    "Tunghaan",
    "Tungkil",
    "Tungkop",
    "Vito",
)

# Approximate WGS84 pins for common Minglanilla destinations.
MINGLANILLA_LANDMARKS = {
    "municipal_hall": {
        "label": "Minglanilla Municipal Hall (Poblacion)",
        "lat": 10.2450,
        "lng": 123.7968,
    },
    "public_market": {
        "label": "Minglanilla Public Market",
        "lat": 10.2442,
        "lng": 123.7957,
    },
    "gaisano_grand": {
        "label": "Gaisano Grand Minglanilla",
        "lat": 10.2503,
        "lng": 123.7896,
    },
    "tulay": {"label": "Tulay", "lat": 10.2389, "lng": 123.7914},
    "tunghaan": {"label": "Tunghaan", "lat": 10.2530, "lng": 123.7900},
    "linao": {"label": "Linao", "lat": 10.2548, "lng": 123.8100},
    "calajoan": {"label": "Calajo-an", "lat": 10.2396, "lng": 123.8030},
}

AMENITY_OPTIONS = {
    "wifi": {
        "label": "Wi-Fi",
        "keywords": ("wi-fi", "wifi", "wireless internet", "internet"),
    },
    "aircon": {
        "label": "Aircon",
        "keywords": ("aircon", "air-con", "air conditioning", "air-conditioning", "a/c"),
    },
    "private_cr": {
        "label": "Private CR",
        "keywords": (
            "private cr",
            "private bath",
            "private toilet",
            "own cr",
            "own comfort room",
            "en-suite",
            "ensuite",
        ),
    },
    "kitchen": {
        "label": "Kitchen access",
        "keywords": ("kitchen", "cooking area", "cook"),
    },
    "laundry": {
        "label": "Laundry area",
        "keywords": ("laundry", "washing machine", "washer"),
    },
    "parking": {
        "label": "Parking",
        "keywords": ("parking", "garage", "car park"),
    },
    "electric_fan": {
        "label": "Electric fan",
        "keywords": ("electric fan", "wall fan", "ceiling fan"),
    },
    "study_area": {
        "label": "Study area",
        "keywords": ("study area", "study desk", "study table", "workspace"),
    },
    "cctv_gated": {
        "label": "CCTV / gated entry",
        "keywords": ("cctv", "gated", "security camera", "gate"),
    },
    "water_tank": {
        "label": "Backup water tank",
        "keywords": ("water tank", "water storage", "backup water"),
    },
    "generator": {
        "label": "Backup generator",
        "keywords": ("generator", "backup power"),
    },
    "submeter": {
        "label": "Sub-meter",
        "keywords": ("sub-meter", "submeter", "sub meter", "own meter"),
    },
}

WEIGHTS = {
    "budget": 0.32,
    "location": 0.24,
    "category": 0.24,
    "amenities": 0.20,
}


def _normalize(value):
    return str(value or "").strip().casefold()


MAX_CUSTOM_TAGS = 20
MAX_CUSTOM_TAG_LENGTH = 40


def parse_custom_tags(raw):
    """Normalise a comma-separated string or list into a deduped tag list."""
    if raw is None:
        return []
    if isinstance(raw, str):
        parts = raw.split(",")
    elif isinstance(raw, (list, tuple)):
        parts = raw
    else:
        return []
    tags = []
    seen = set()
    for part in parts:
        tag = str(part or "").strip()[:MAX_CUSTOM_TAG_LENGTH]
        if not tag:
            continue
        key = tag.casefold()
        if key in seen:
            continue
        seen.add(key)
        tags.append(tag)
        if len(tags) >= MAX_CUSTOM_TAGS:
            break
    return tags


def property_search_corpus(accommodation, room_rows=None):
    """Everything a custom seeker tag may be matched against, lower-cased."""
    parts = []
    tags = getattr(accommodation, "custom_tags", None) or []
    if isinstance(tags, (list, tuple)):
        parts.extend(str(tag) for tag in tags)
    elif tags:
        parts.append(str(tags))
    parts.extend(
        [
            accommodation.description,
            accommodation.facilities,
            accommodation.rules,
        ]
    )
    if room_rows is None:
        room_rows = list(accommodation.rooms.all().values("description"))
    for room in room_rows:
        if isinstance(room, dict):
            parts.append(room.get("description") or "")
        else:
            parts.append(getattr(room, "description", "") or "")
    return _normalize(" ".join(str(part or "") for part in parts))


def tag_matches(tag, corpus):
    needle = _normalize(tag)
    return bool(needle) and needle in corpus


def property_barangay(accommodation):
    """Return the stored barangay, falling back to text derived from the address."""
    stored = str(getattr(accommodation, "barangay", "") or "").strip()
    if stored:
        return stored
    address = _normalize(accommodation.address)
    if not address:
        return ""
    for barangay in MINGLANILLA_BARANGAYS:
        needle = _normalize(barangay)
        if needle in address:
            return barangay
        # Accept the common hyphen/spacing variants, e.g. "Calajoan".
        compact_needle = needle.replace(" ", "").replace("-", "")
        compact_address = address.replace(" ", "").replace("-", "")
        if compact_needle in compact_address:
            return barangay
    return ""


def property_amenities(accommodation):
    custom = getattr(accommodation, "custom_tags", None) or []
    custom_text = " ".join(str(tag) for tag in custom) if isinstance(custom, (list, tuple)) else str(custom)
    text = _normalize(f"{custom_text} {accommodation.facilities} {accommodation.description}")
    matched = set()
    for key, option in AMENITY_OPTIONS.items():
        if any(keyword in text for keyword in option["keywords"]):
            matched.add(key)
    return matched


def _rules_text(accommodation):
    return _normalize(accommodation.rules)


def _rule_disallows(text, phrases):
    return any(phrase in text for phrase in phrases)


def property_rule_flags(accommodation):
    text = _rules_text(accommodation)
    return {
        "visitors_forbidden": _rule_disallows(
            text,
            (
                "no visitors",
                "visitors are not allowed",
                "visitors not allowed",
                "visitor not allowed",
            ),
        ),
        "pets_forbidden": _rule_disallows(
            text,
            ("no pets", "no pet", "pets are not allowed", "pets not allowed", "pet not allowed"),
        ),
        "has_curfew": "curfew" in text,
    }


def haversine_meters(lat1, lng1, lat2, lng2):
    radius = 6371000.0
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    d_phi = phi2 - phi1
    d_lambda = math.radians(float(lng2) - float(lng1))
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


def _clamp(value, low=0.0, high=1.0):
    return max(low, min(high, value))


def _destination(preference):
    if not preference:
        return None
    key = preference.destination_key
    if key in MINGLANILLA_LANDMARKS:
        landmark = MINGLANILLA_LANDMARKS[key]
        return {
            "key": key,
            "label": preference.destination_label or landmark["label"],
            "lat": landmark["lat"],
            "lng": landmark["lng"],
        }
    if (
        preference.destination_lat is not None
        and preference.destination_lng is not None
        and (preference.destination_label or key == "custom")
    ):
        return {
            "key": "custom",
            "label": preference.destination_label or "Custom destination",
            "lat": preference.destination_lat,
            "lng": preference.destination_lng,
        }
    return None


def _fmt_peso(value):
    return f"₱{int(value):,}"


def _budget_component(preference, monthly_rent):
    low = preference.min_budget
    high = preference.max_budget
    if monthly_rent is None:
        return 0.5, "Monthly rent is not listed yet."
    if low is None and high is None:
        return 1.0, "No budget limit set."
    rent = float(monthly_rent)
    if high is not None and rent > float(high):
        overshoot = rent - float(high)
        score = _clamp(1 - overshoot / max(float(high), 1.0))
        return (
            score,
            f"{_fmt_peso(rent)} is above your {_fmt_peso(high)} limit.",
        )
    if low is not None and rent < float(low):
        return (
            1.0,
            f"{_fmt_peso(rent)} is below your {_fmt_peso(low)} minimum.",
        )
    if low is not None and high is not None:
        detail = f"{_fmt_peso(rent)} fits your {_fmt_peso(low)}–{_fmt_peso(high)} range."
    elif high is not None:
        detail = f"{_fmt_peso(rent)} is within your {_fmt_peso(high)} limit."
    else:
        detail = f"{_fmt_peso(rent)} is above your {_fmt_peso(low)} minimum."
    return 1.0, detail


def _location_component(preference, accommodation, barangay):
    preferred = (preference.barangay or "").strip()
    destination = _destination(preference)
    barangay_score = None
    barangay_detail = ""
    if preferred and preferred != "Any barangay":
        barangay_score = 1.0 if _normalize(preferred) == _normalize(barangay) else 0.0
        barangay_detail = (
            f"Matches your preferred {preferred} barangay."
            if barangay_score
            else f"Located in {barangay or 'an unlisted barangay'}, not {preferred}."
        )

    proximity_score = None
    proximity_detail = ""
    if destination and accommodation.lat is not None and accommodation.lng is not None:
        distance = haversine_meters(
            accommodation.lat,
            accommodation.lng,
            destination["lat"],
            destination["lng"],
        )
        proximity_score = _clamp(1 - distance / 6000.0)
        proximity_detail = (
            f"About {distance / 1000:.1f} km from {destination['label']}."
            if distance >= 1000
            else f"About {round(distance)} m from {destination['label']}."
        )

    if barangay_score is not None and proximity_score is not None:
        return (
            barangay_score * 0.6 + proximity_score * 0.4,
            f"{barangay_detail} {proximity_detail}".strip(),
        )
    if barangay_score is not None:
        return barangay_score, barangay_detail
    if proximity_score is not None:
        return proximity_score, proximity_detail
    return 1.0, "No location preference set."


def _capacity_component(preference, accommodation, room_rows, data):
    needed = max(1, int(preference.number_of_occupants or 1))
    if accommodation.type == "House":
        capacity = int(accommodation.max_occupants or 1)
        is_available = bool(data.get("available"))
        if is_available and capacity >= needed:
            return 1.0, f"Whole house fits {needed} occupant{'s' if needed != 1 else ''}."
        if capacity >= needed and not is_available:
            return 0.4, "The house has enough space but is currently reserved."
        return _clamp(capacity / needed) * 0.5, (
            f"House capacity is {capacity}, below the {needed} requested."
        )

    available_slots = [
        int(room.get("slots_remaining") or 0)
        for room in room_rows
        if room.get("status") == "available"
    ]
    best = max(available_slots, default=0)
    if best >= needed:
        return 1.0, f"A room has {best} open slot{'s' if best != 1 else ''} for {needed} occupant{'s' if needed != 1 else ''}."
    if best > 0:
        return _clamp(best / needed) * 0.6, (
            f"Only {best} slot{'s' if best != 1 else ''} available for {needed} occupants."
        )
    fallback_capacity = int(accommodation.max_occupants or 1)
    if fallback_capacity >= needed:
        return 0.3, "No rooms are currently available."
    return 0.0, f"No available room fits {needed} occupants."


def _amenities_rules_component(preference, accommodation, amenities, corpus):
    wanted = [key for key in (preference.amenities or []) if key in AMENITY_OPTIONS]
    matched_amenities = [key for key in wanted if key in amenities]
    custom_tags = parse_custom_tags(getattr(preference, "custom_tags", None))
    matched_custom = [tag for tag in custom_tags if tag_matches(tag, corpus)]

    items = []
    for key in wanted:
        matched = key in amenities
        items.append(
            {
                "key": key,
                "label": AMENITY_OPTIONS[key]["label"],
                "kind": "amenity",
                "matched": matched,
                "confirmed": True,
            }
        )
    for tag in custom_tags:
        matched = tag_matches(tag, corpus)
        items.append(
            {
                "key": f"custom:{tag}",
                "label": tag,
                "kind": "custom",
                "matched": matched,
                # Keyword matches are a best guess; ask the owner to confirm.
                "confirmed": False,
            }
        )

    if wanted or custom_tags:
        total = len(wanted) + len(custom_tags)
        matched_total = len(matched_amenities) + len(matched_custom)
        amenity_score = matched_total / total if total else 1.0
        segments = []
        if wanted:
            segments.append(f"{len(matched_amenities)} of {len(wanted)} wanted amenities")
        if custom_tags:
            segments.append(f"{len(matched_custom)} of {len(custom_tags)} custom needs")
        amenity_detail = f"{matched_total} of {total} requested matches"
        if segments:
            amenity_detail = f"{amenity_detail} ({'; '.join(segments)})."
        else:
            amenity_detail += "."
    else:
        amenity_score = 1.0
        amenity_detail = "No amenity requirements set."

    flags = property_rule_flags(accommodation)
    rule_scores = []
    rule_notes = []
    if preference.wants_visitors_allowed:
        forbidden = flags["visitors_forbidden"]
        rule_scores.append(0.0 if forbidden else 1.0)
        items.append(
            {
                "key": "visitors",
                "label": "Visitors allowed",
                "kind": "rule",
                "matched": not forbidden,
                "confirmed": True,
            }
        )
        if forbidden:
            rule_notes.append("Visitors are not allowed by house rules.")
    if preference.has_pets:
        forbidden = flags["pets_forbidden"]
        rule_scores.append(0.0 if forbidden else 1.0)
        items.append(
            {
                "key": "pets",
                "label": "Pets allowed",
                "kind": "rule",
                "matched": not forbidden,
                "confirmed": True,
            }
        )
        if forbidden:
            rule_notes.append("Pets are not allowed by house rules.")
    if flags["has_curfew"] and not preference.accepts_curfew:
        rule_scores.append(0.0)
        rule_notes.append("This property has a curfew you did not accept.")
        items.append(
            {
                "key": "curfew",
                "label": "No curfew",
                "kind": "rule",
                "matched": False,
                "confirmed": True,
            }
        )
    elif flags["has_curfew"]:
        rule_scores.append(1.0)
        items.append(
            {
                "key": "curfew",
                "label": "No curfew",
                "kind": "rule",
                "matched": True,
                "confirmed": True,
            }
        )

    if rule_scores:
        rules_score = sum(rule_scores) / len(rule_scores)
    else:
        rules_score = 1.0

    score = amenity_score * 0.7 + rules_score * 0.3
    detail = amenity_detail
    if rule_notes:
        detail = f"{detail} {' '.join(rule_notes)}".strip()
    elif rule_scores:
        detail = f"{detail} House rules are compatible.".strip()
    return score, detail, items


def suitability_for(accommodation, preference, room_rows, data):
    """Return a transparent 0-100 match payload, or None without preferences."""
    if not preference:
        return None

    barangay = data.get("barangay") or property_barangay(accommodation)
    amenities = property_amenities(accommodation)

    # Cheapest available option for the requested number of occupants.
    needed = max(1, int(preference.number_of_occupants or 1))
    if accommodation.type == "House":
        monthly_rent = accommodation.price
    else:
        fitting = [
            int(room["price"])
            for room in room_rows
            if room.get("status") == "available"
            and int(room.get("slots_remaining") or 0) >= needed
            and int(room.get("price") or 0) > 0
        ]
        if fitting:
            monthly_rent = min(fitting)
        else:
            prices = [int(room["price"]) for room in room_rows if int(room.get("price") or 0) > 0]
            monthly_rent = min(prices) if prices else accommodation.price

    budget_score, budget_detail = _budget_component(preference, monthly_rent)
    location_score, location_detail = _location_component(
        preference, accommodation, barangay
    )
    category_score, capacity_detail = _capacity_component(
        preference, accommodation, room_rows, data
    )
    preferred_type = (preference.accommodation_type or "").strip()
    if preferred_type and preferred_type != "Any type":
        type_score = 1.0 if preferred_type == accommodation.type else 0.0
        type_detail = (
            f"Matches your preferred {preferred_type} type."
            if type_score
            else f"This is a {accommodation.type}, not a {preferred_type}."
        )
    else:
        type_score = 1.0
        type_detail = "No accommodation type preference set."
    category_score = type_score * 0.5 + category_score * 0.5
    category_detail = f"{type_detail} {capacity_detail}".strip()

    amenities_score, amenities_detail, preference_items = _amenities_rules_component(
        preference, accommodation, amenities, property_search_corpus(accommodation, room_rows)
    )

    components = (
        ("budget", "Budget", budget_score, budget_detail),
        ("location", "Location & proximity", location_score, location_detail),
        ("category", "Type & capacity", category_score, category_detail),
        ("amenities", "Amenities & rules", amenities_score, amenities_detail),
    )
    total = sum(WEIGHTS[key] * score for key, _label, score, _detail in components)
    score = int(round(_clamp(total) * 100))
    return {
        "score": score,
        "label": f"{score}% match",
        "breakdown": [
            {
                "key": key,
                "label": label,
                "score": int(round(_clamp(component_score) * 100)),
                "detail": detail,
            }
            for key, label, component_score, detail in components
        ],
        "destination": _destination(preference),
        "preferences": preference_items,
        "requested_count": len(preference_items),
        "matched_count": sum(1 for item in preference_items if item["matched"]),
    }
