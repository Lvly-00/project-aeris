"""Shared caps for user-supplied text.

These mirror the browser ``maxlength`` attributes so an API client cannot
submit a value the UI would never allow. No model/migration changes are made
here: database columns keep their existing lengths, and these constants are
always chosen to fit inside them.
"""

EMAIL_MAX_LENGTH = 254  # RFC 5321 / Django EmailField default
NAME_MAX_LENGTH = 100  # first name, last name, contact name
PASSWORD_MAX_LENGTH = 128  # long passphrases, bounded to limit hashing cost
PHONE_MAX_LENGTH = 20  # E.164 plus separators
TEXT_MAX_LENGTH = 255  # ordinary single-line text with no specific rule
LONG_TEXT_MAX_LENGTH = 5000  # free-form notes, messages and descriptions
