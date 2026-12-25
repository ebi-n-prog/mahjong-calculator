import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python"))

HAS_MAHJONG = importlib.util.find_spec("mahjong") is not None

if HAS_MAHJONG:
    import hand_validator as hv


def base_payload(**overrides):
    payload = {
        "hand": [
            "1m", "2m", "3m",
            "2p", "3p", "4p",
            "3s", "4s", "5s",
            "6s", "7s", "8s",
            "1z", "1z",
        ],
        "melds": [],
        "dora_indicators": [],
        "ura_dora_indicators": [],
        "honba": 0,
        "kyotaku": 0,
        "win_index": 13,
        "win_method": "ron",
        "player_wind": "1z",
        "round_wind": "1z",
        "riichi": False,
        "double_riichi": False,
        "ippatsu": False,
        "rinshan": False,
        "chankan": False,
        "haitei": False,
        "houtei": False,
    }
    payload.update(overrides)
    return payload


@unittest.skipUnless(HAS_MAHJONG, "mahjong package is not installed in this environment")
class TestValidationAndConditions(unittest.TestCase):
    def test_valid_closed_hand(self):
        res = hv.validate_hand_input(base_payload())
        self.assertTrue(res["ok"], res["message"])

    def test_chankan_allowed_without_own_kan(self):
        """槍槓は相手の加槓に対するロンなので自分の槓は不要。"""
        res = hv.validate_hand_input(base_payload(win_method="ron", chankan=True))
        self.assertTrue(res["ok"], res["message"])

    def test_chankan_rejected_on_tsumo(self):
        res = hv.validate_hand_input(base_payload(win_method="tsumo", chankan=True))
        self.assertFalse(res["ok"])

    def test_rinshan_requires_own_kan_and_tsumo(self):
        # 槓なしツモは不可
        self.assertFalse(hv.validate_hand_input(base_payload(win_method="tsumo", rinshan=True))["ok"])
        # 槓ありロンは不可
        hand_11 = ["1m", "2m", "3m", "2p", "3p", "4p", "3s", "4s", "5s", "1z", "1z"]
        kan_meld = [{"type": "ankan", "opened": False, "tiles": ["9s", "9s", "9s", "9s"]}]
        self.assertFalse(
            hv.validate_hand_input(base_payload(hand=hand_11, melds=kan_meld, win_index=10, win_method="ron", rinshan=True))["ok"]
        )
        # 槓ありツモは可
        self.assertTrue(
            hv.validate_hand_input(base_payload(hand=hand_11, melds=kan_meld, win_index=10, win_method="tsumo", rinshan=True))["ok"]
        )

    def test_haitei_houtei_conflicts(self):
        self.assertFalse(hv.validate_hand_input(base_payload(win_method="ron", haitei=True))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(win_method="tsumo", houtei=True))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(win_method="tsumo", haitei=True, houtei=True))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(win_method="ron", houtei=True, chankan=True))["ok"])

    def test_riichi_conflicts(self):
        self.assertFalse(hv.validate_hand_input(base_payload(riichi=True, double_riichi=True))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(ippatsu=True))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(ura_dora_indicators=["1m"]))["ok"])
        open_hand = ["1m", "2m", "3m", "2p", "3p", "4p", "3s", "4s", "5s", "1z", "1z"]
        pon_meld = [{"type": "pon", "opened": True, "tiles": ["5z", "5z", "5z"]}]
        self.assertFalse(
            hv.validate_hand_input(base_payload(hand=open_hand, melds=pon_meld, win_index=10, riichi=True))["ok"]
        )

    def test_tile_limit_and_invalid_honba(self):
        too_many = ["1m", "1m", "1m", "1m", "1m", "2m", "3m", "4m", "5m", "6m", "7m", "8m", "9m", "1z"]
        self.assertFalse(hv.validate_hand_input(base_payload(hand=too_many))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(honba="abc"))["ok"])
        self.assertFalse(hv.validate_hand_input(base_payload(kyotaku=21))["ok"])


@unittest.skipUnless(HAS_MAHJONG, "mahjong package is not installed in this environment")
class TestScoringCases(unittest.TestCase):
    def test_pinfu_riichi_with_red_and_dora(self):
        payload = base_payload(
            hand=[
                "1m", "2m", "3m",
                "2p", "3p", "4p",
                "3s", "4s", "5sr",
                "6s", "7s", "8s",
                "2m", "2m",
            ],
            win_index=10,  # 7sで両面待ち（平和成立）
            win_method="ron",
            player_wind="2z",
            round_wind="1z",
            riichi=True,
            dora_indicators=["1m"],  # ドラ2m (雀頭で2枚)
            ura_dora_indicators=["2p"],  # 裏ドラ3p (1枚)
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertIn("dora_breakdown", res)
        self.assertIn("yaku_details", res)
        self.assertEqual(res["dora_breakdown"]["aka"], 1)
        self.assertEqual(res["dora_breakdown"]["dora"], 2)
        self.assertEqual(res["dora_breakdown"]["ura"], 1)
        self.assertEqual(res["dora_breakdown"]["total"], 4)

    def test_chiitoitsu(self):
        payload = base_payload(
            hand=[
                "1m", "1m", "3m", "3m", "5m", "5mr",
                "2p", "2p", "4p", "4p", "6s", "6s", "7z", "7z",
            ],
            win_index=13,
            win_method="ron",
            player_wind="2z",
            round_wind="1z",
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertEqual(res["fu"], 25)
        self.assertIn("七対子", res["yaku"])

    def test_kokushi_musou(self):
        payload = base_payload(
            hand=[
                "1m", "9m", "1p", "9p", "1s", "9s",
                "1z", "2z", "3z", "4z", "5z", "6z", "7z", "7z",
            ],
            win_index=12,
            win_method="ron",
            player_wind="2z",
            round_wind="1z",
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertTrue(res["is_yakuman"])
        self.assertEqual(res["cost"]["main"], 32000)

    def test_chankan_scoring(self):
        payload = base_payload(
            hand=[
                "1m", "2m", "3m",
                "2p", "3p", "4p",
                "3s", "4s", "5s",
                "6s", "7s", "8s",
                "5z", "5z",
            ],
            win_index=13,
            win_method="ron",
            chankan=True,
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertIn("槍槓", res["yaku"])

    def test_rinshan_kaihou_with_kakan(self):
        payload = base_payload(
            hand=[
                "2m", "3m", "4m",
                "2p", "3p", "4p",
                "3s", "4s", "5s",
                "6p", "6p",
            ],
            melds=[{"type": "kakan", "opened": True, "tiles": ["5z", "5z", "5z", "5z"]}],
            win_index=10,
            win_method="tsumo",
            rinshan=True,
            player_wind="2z",
            round_wind="1z",
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertIn("嶺上開花", res["yaku"])
        self.assertIn("役牌 白", res["yaku"])

    def test_honba_and_kyotaku(self):
        payload = base_payload(
            hand=[
                "1m", "2m", "3m",
                "2p", "3p", "4p",
                "3s", "4s", "5s",
                "6s", "7s", "8s",
                "2m", "2m",
            ],
            win_index=10,
            win_method="ron",
            riichi=True,
            honba=2,
            kyotaku=3,
            player_wind="2z",
            round_wind="1z",
        )
        res = hv.calculate_hand_value(payload)
        self.assertTrue(res["ok"], res["message"])
        self.assertEqual(res["honba"], 2)
        self.assertEqual(res["kyotaku"], 3)
        self.assertEqual(res["cost"]["main_bonus"], 600)


if __name__ == "__main__":
    unittest.main(verbosity=2)
