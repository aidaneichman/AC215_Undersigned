"""A campaign page shows how the letter starts, never who signed it."""

from platform_api import OPENING_WORDS, _opening


def test_the_opening_stops_before_the_signature():
    letter = "Dear EPA, replace every lead pipe. " + "We mean it. " * 5 + "\nSincerely,\nPat Example\nSometown"
    out = _opening(letter)
    assert out.startswith("Dear EPA, replace every lead pipe.")
    assert "Pat" not in out and "Sometown" not in out


def test_the_opening_is_short_and_hides_an_introduction():
    assert len(_opening("word " * 500).split()) == OPENING_WORDS
    assert "Example" not in _opening("My name is Pat Example and I drink tap water.")
    assert "concerned about lead" in _opening("I am concerned about lead.")
