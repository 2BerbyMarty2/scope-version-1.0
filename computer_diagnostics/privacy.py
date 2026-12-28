import os
import re

# "user:password@" at the start of a proxy address, with or without
# a scheme (http://) in front of it.
_CREDENTIALS = re.compile(
    r"^(?P<scheme>[a-z][a-z0-9+.-]*://)?[^/\s]*@",
    re.IGNORECASE,
)


def hide_credentials(address):
    """Replace the user name and password in a proxy address with ***."""

    if not address:

        return address

    return _CREDENTIALS.sub(
        lambda match: (
            (match.group("scheme") or "")
            + "***@"
        ),
        address,
    )


def hide_home(text, include_private=False):
    """
    Show the home directory as ~, so paths in the report don't carry
    the user name. With include_private the text is returned as it is.
    """

    if not text or include_private:

        return text

    home = os.path.expanduser("~")

    if not home or home in (os.sep, "~"):

        return text

    return text.replace(home, "~")
