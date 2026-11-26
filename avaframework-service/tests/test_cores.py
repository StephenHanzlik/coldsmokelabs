import configparser

from app import cores


def test_from_env():
    assert cores.from_env(None) == 1
    assert cores.from_env("") == 1
    assert cores.from_env("4") == 4
    assert cores.from_env(" 2 ") == 2
    assert cores.from_env("0") == 1
    assert cores.from_env("-3") == 1
    assert cores.from_env("auto") == 1


def test_pin_writes_avaframes_override(tmp_path):
    path = cores.pin(4, tmp_path)
    cfg = configparser.ConfigParser()
    cfg.read(path)
    assert cfg["MAIN"].getint("nCPU") == 4
