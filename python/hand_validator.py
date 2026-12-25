import json
from collections import Counter

from mahjong.constants import EAST, SOUTH, WEST, NORTH
from mahjong.hand_calculating.hand import HandCalculator
from mahjong.hand_calculating.hand_config import HandConfig, OptionalRules
from mahjong.meld import Meld

VALID_TILES = {
    *(f"{n}m" for n in range(1, 10)),
    *(f"{n}p" for n in range(1, 10)),
    *(f"{n}s" for n in range(1, 10)),
    *(f"{n}z" for n in range(1, 8)),
}
RED_TILES = {"5mr": "5m", "5pr": "5p", "5sr": "5s"}
MELD_TYPES = {
    "chi": Meld.CHI,
    "pon": Meld.PON,
    "daiminkan": Meld.KAN,
    "ankan": Meld.KAN,
    "kakan": Meld.SHOUMINKAN,
}
WINDS = {"1z": EAST, "2z": SOUTH, "3z": WEST, "4z": NORTH}
YAKU_NAMES = {
    "Menzen Tsumo": "門前清自摸和", "Riichi": "立直", "Daburu Riichi": "ダブル立直",
    "Ippatsu": "一発", "Tanyao": "断么九", "Pinfu": "平和", "Iipeiko": "一盃口",
    "Ryanpeikou": "二盃口", "Sanshoku Doujun": "三色同順", "Ittsu": "一気通貫",
    "Sanshoku Doukou": "三色同刻", "Chankan": "槍槓", "Yakuhai (haku)": "役牌 白", "Yakuhai (hatsu)": "役牌 發",
    "Yakuhai (chun)": "役牌 中", "Yakuhai (wind of place)": "役牌 自風",
    "Yakuhai (wind of round)": "役牌 場風",
    "Seat Wind East": "役牌 東（自風）", "Seat Wind South": "役牌 南（自風）",
    "Seat Wind West": "役牌 西（自風）", "Seat Wind North": "役牌 北（自風）",
    "Round Wind East": "役牌 東（場風）", "Round Wind South": "役牌 南（場風）",
    "Round Wind West": "役牌 西（場風）", "Round Wind North": "役牌 北（場風）",
    "Toitoi": "対々和", "Sanankou": "三暗刻",
    "Sankantsu": "三槓子", "Chiitoitsu": "七対子", "Honitsu": "混一色", "Chinitsu": "清一色",
    "Chanta": "混全帯么九", "Junchan": "純全帯么九", "Honroutou": "混老頭",
    "Shousangen": "小三元", "Daisangen": "大三元", "Suuankou": "四暗刻",
    "Suuankou tanki": "四暗刻単騎", "Kokushi Musou": "国士無双", "Kokushi Musou 13面待ち": "国士無双十三面",
    "Chuuren Poutou": "九蓮宝燈", "Junsei Chuuren Poutou": "純正九蓮宝燈", "Ryuuiisou": "緑一色",
    "Chinroutou": "清老頭", "Tsuuiisou": "字一色", "Daisuuushi": "大四喜", "Daisuushi": "大四喜",
    "Shousuushi": "小四喜", "Shousuushi": "小四喜", "Nagashi Mangan": "流し満貫",
    "Tenhou": "天和", "Chiihou": "地和", "Renhou": "人和", "Rinshan Kaihou": "嶺上開花",
    "Chankan": "槍槓", "Haitei Raoyue": "海底摸月", "Houtei Raoyui": "河底撈魚",
    "Dora": "ドラ", "Ura Dora": "裏ドラ", "Aka Dora": "赤ドラ", "Kita": "抜きドラ",
}
FU_NAMES = {
    "base": "基本符", "closed_ron": "門前ロン", "tsumo": "ツモ", "pair": "雀頭",
    "pair_wait": "単騎待ち", "closed_pon": "暗刻", "open_pon": "明刻",
    "closed_terminal_pon": "么九牌の暗刻", "open_terminal_pon": "么九牌の明刻",
    "closed_kan": "暗槓", "open_kan": "明槓", "closed_terminal_kan": "么九牌の暗槓",
    "open_terminal_kan": "么九牌の明槓", "closed_chi": "順子", "open_chi": "順子",
    "kanchan": "嵌張待ち", "penchan": "辺張待ち", "value_pair": "役牌の雀頭",
}


def normalize_tile(code: str) -> str:
    return RED_TILES.get(code, code)


def _tile_type_index(code: str) -> int:
    normalized = normalize_tile(code)
    rank = int(normalized[0])
    suit = normalized[1]
    offset = {"m": 0, "p": 9, "s": 18, "z": 27}[suit]
    return offset + rank - 1


class TileIdAllocator:
    """牌種ごとに重複しない136形式IDを割り当てる。"""
    def __init__(self):
        self.used = set()
        self.counts = Counter()
        self.normal_five_counts = Counter()

    def allocate(self, code: str) -> int:
        if code in RED_TILES:
            tile_id = {"5mr": 16, "5pr": 52, "5sr": 88}[code]
            if tile_id in self.used:
                raise ValueError("赤ドラは各色1枚までです。")
        else:
            base = _tile_type_index(code) * 4
            if code in ("5m", "5p", "5s"):
                base += 1  # 赤5専用ID(16/52/88)を避ける
                copy_number = self.normal_five_counts[code]
                if copy_number >= 3:
                    raise ValueError(f"{code}は通常牌3枚までです。")
                self.normal_five_counts[code] += 1
            else:
                copy_number = self.counts[normalize_tile(code)]
                if copy_number >= 4:
                    raise ValueError(f"{normalize_tile(code)}は4枚を超えています。")
            tile_id = base + copy_number
        if tile_id in self.used:
            raise ValueError("牌IDが重複しました。入力を確認してください。")
        self.used.add(tile_id)
        self.counts[normalize_tile(code)] += 1
        return tile_id


def _validate_meld(meld):
    meld_type = meld.get("type")
    tiles = meld.get("tiles", [])
    if meld_type not in MELD_TYPES:
        return False, "副露の種類が不正です。"
    if meld_type == "chi":
        if len(tiles) != 3:
            return False, "チーは3枚で入力してください。"
        normalized = [normalize_tile(x) for x in tiles]
        if any(x.endswith("z") for x in normalized):
            return False, "字牌ではチーできません。"
        suits = {x[-1] for x in normalized}
        ranks = sorted(int(x[0]) for x in normalized)
        if len(suits) != 1 or ranks != list(range(ranks[0], ranks[0] + 3)):
            return False, "チーは同じ種類の連続した3枚で入力してください。"
    elif meld_type == "pon":
        if len(tiles) != 3 or len({normalize_tile(x) for x in tiles}) != 1:
            return False, "ポンは同じ牌3枚で入力してください。"
    elif len(tiles) != 4 or len({normalize_tile(x) for x in tiles}) != 1:
        return False, "槓は同じ牌4枚で入力してください。"
    return True, ""


def _validate_payload(payload):
    hand = payload.get("hand", [])
    melds = payload.get("melds", [])
    dora = payload.get("dora_indicators", [])
    ura = payload.get("ura_dora_indicators", [])
    win_index = payload.get("win_index")
    win_method = payload.get("win_method")
    player_wind = payload.get("player_wind")
    round_wind = payload.get("round_wind")

    if not isinstance(hand, list) or not isinstance(melds, list):
        return "手牌または副露の入力形式が不正です。"
    if len(melds) > 4:
        return "副露は最大4組です。"
    expected_hand_count = 14 - 3 * len(melds)
    if len(hand) != expected_hand_count:
        return f"手牌は{expected_hand_count}枚必要です。現在は{len(hand)}枚です。"
    if not isinstance(win_index, int) or not (0 <= win_index < len(hand)):
        return "和了牌の指定が不正です。"
    if win_method not in ("ron", "tsumo"):
        return "和了方法が不正です。"
    if player_wind not in WINDS or round_wind not in WINDS:
        return "自風または場風が不正です。"
    if not isinstance(dora, list) or not isinstance(ura, list):
        return "ドラ表示牌の入力形式が不正です。"
    if len(dora) > 5 or len(ura) > 5:
        return "ドラ表示牌はそれぞれ最大5枚です。"

    all_tiles = list(hand) + list(dora) + list(ura)
    for meld in melds:
        valid, message = _validate_meld(meld)
        if not valid:
            return message
        all_tiles.extend(meld.get("tiles", []))
    invalid = [code for code in all_tiles if code not in VALID_TILES and code not in RED_TILES]
    if invalid:
        return f"不正な牌コードがあります: {', '.join(invalid)}"
    counts = Counter(normalize_tile(code) for code in all_tiles)
    if any(count > 4 for count in counts.values()):
        return "手牌・副露・ドラ表示牌を合わせて、同じ種類の牌は4枚までです。"

    riichi = bool(payload.get("riichi"))
    double_riichi = bool(payload.get("double_riichi"))
    ippatsu = bool(payload.get("ippatsu"))
    rinshan = bool(payload.get("rinshan"))
    chankan = bool(payload.get("chankan"))
    haitei = bool(payload.get("haitei"))
    houtei = bool(payload.get("houtei"))
    has_open_meld = any(meld["type"] != "ankan" for meld in melds)
    if double_riichi and riichi:
        return "リーチとダブルリーチは同時に指定せず、ダブルリーチだけを選択してください。"
    if (riichi or double_riichi) and has_open_meld:
        return "チー・ポン・明槓・加槓がある場合、リーチできません。"
    if ippatsu and not (riichi or double_riichi):
        return "一発はリーチまたはダブルリーチと同時に指定してください。"
    if chankan and win_method != "ron":
        return "槍槓はロンの場合のみ指定できます。"
    if rinshan and win_method != "tsumo":
        return "嶺上開花はツモの場合のみ指定できます。"
    if rinshan and not any(m["type"] in ("daiminkan", "ankan", "kakan") for m in melds):
        return "嶺上開花には自分の槓（暗槓・大明槓・加槓）が必要です。"
    if haitei and win_method != "tsumo":
        return "海底摸月はツモの場合のみ指定できます。"
    if houtei and win_method != "ron":
        return "河底撈魚はロンの場合のみ指定できます。"
    if haitei and houtei:
        return "海底摸月と河底撈魚は同時に指定できません。"
    if (haitei and rinshan) or (houtei and chankan):
        return "海底/河底と嶺上/槍槓は同時に指定できません。"
    try:
        honba = int(payload.get("honba", 0))
        kyotaku = int(payload.get("kyotaku", 0))
    except (TypeError, ValueError):
        return "本場・供託は整数で入力してください。"
    if not (0 <= honba <= 20 and 0 <= kyotaku <= 20):
        return "本場・供託は0～20の範囲で入力してください。"
    if ura and not (riichi or double_riichi):
        return "裏ドラを指定する場合はリーチまたはダブルリーチが必要です。"
    return None


def calculate_hand_value(payload):
    """入力検証後、mahjongライブラリで役・翻・符・点数を計算する。"""
    error = _validate_payload(payload)
    if error:
        return {"ok": False, "message": error}

    hand = payload["hand"]
    melds_input = payload.get("melds", [])
    allocator = TileIdAllocator()
    try:
        hand_ids = [allocator.allocate(code) for code in hand]
        meld_objects = []
        for item in melds_input:
            ids = [allocator.allocate(code) for code in item["tiles"]]
            meld_objects.append(Meld(
                meld_type=MELD_TYPES[item["type"]],
                tiles=ids,
                opened=(item["type"] != "ankan"),
            ))
        dora_ids = [allocator.allocate(code) for code in payload.get("dora_indicators", [])]
        ura_ids = [allocator.allocate(code) for code in payload.get("ura_dora_indicators", [])]
    except ValueError as exc:
        return {"ok": False, "message": str(exc)}

    for meld in meld_objects:
        if not meld.is_valid():
            return {"ok": False, "message": "副露の牌構成が麻雀ライブラリの検証に通りません。"}

    riichi = bool(payload.get("riichi"))
    double_riichi = bool(payload.get("double_riichi"))
    options = OptionalRules(has_open_tanyao=True, has_aka_dora=True, has_double_yakuman=True)
    config = HandConfig(
        is_tsumo=(payload["win_method"] == "tsumo"),
        is_riichi=riichi,
        is_daburu_riichi=double_riichi,
        is_ippatsu=bool(payload.get("ippatsu")),
        is_rinshan=bool(payload.get("rinshan")),
        is_chankan=bool(payload.get("chankan")),
        is_haitei=bool(payload.get("haitei")),
        is_houtei=bool(payload.get("houtei")),
        player_wind=WINDS[payload["player_wind"]],
        round_wind=WINDS[payload["round_wind"]],
        tsumi_number=int(payload.get("honba", 0)),
        kyoutaku_number=int(payload.get("kyotaku", 0)),
        options=options,
    )
    win_tile_id = hand_ids[payload["win_index"]]
    result = HandCalculator.estimate_hand_value(
        hand_ids + [tile for meld in meld_objects for tile in meld.tiles],
        win_tile_id,
        melds=meld_objects,
        dora_indicators=dora_ids,
        ura_dora_indicators=ura_ids,
        config=config,
    )
    if result.error:
        errors = {
            HandCalculator.ERR_HAND_NOT_WINNING: "和了形になっていません。牌の組み合わせを確認してください。",
            HandCalculator.ERR_NO_YAKU: "役がありません。ドラだけでは和了できません。",
        }
        return {"ok": False, "message": errors.get(result.error, f"計算できませんでした（{result.error}）。")}

    is_open_hand = any(m["type"] != "ankan" for m in melds_input)
    yaku = []
    yaku_details = []
    dora_breakdown = {"dora": 0, "ura": 0, "aka": 0, "total": 0}
    for item in (result.yaku or []):
        raw_name = getattr(item, "name", str(item))
        ja_name = YAKU_NAMES.get(raw_name, raw_name)
        han_val = item.han_open if is_open_hand else item.han_closed
        if han_val is None:
            han_val = item.han_closed or 0
        is_yk = bool(getattr(item, "is_yakuman", False))
        is_dora = raw_name in ("Dora", "Ura Dora", "Aka Dora")
        yaku.append(ja_name)
        yaku_details.append({
            "name": ja_name,
            "han": int(han_val),
            "is_yakuman": is_yk,
            "is_dora": is_dora,
        })
        if raw_name == "Dora":
            dora_breakdown["dora"] += int(han_val)
        elif raw_name == "Ura Dora":
            dora_breakdown["ura"] += int(han_val)
        elif raw_name == "Aka Dora":
            dora_breakdown["aka"] += int(han_val)
    dora_breakdown["total"] = dora_breakdown["dora"] + dora_breakdown["ura"] + dora_breakdown["aka"]

    fu_details = [
        {"fu": item["fu"], "reason": FU_NAMES.get(item["reason"], item["reason"])}
        for item in (result.fu_details or [])
    ]
    fu_raw_total = sum(int(item["fu"]) for item in fu_details)
    cost = result.cost or {}
    return {
        "ok": True,
        "message": "点数計算が完了しました。",
        "han": result.han,
        "fu": result.fu,
        "fu_raw_total": fu_raw_total,
        "is_open_hand": is_open_hand,
        "is_yakuman": any(bool(getattr(item, "is_yakuman", False)) for item in (result.yaku or [])),
        "yaku": yaku,
        "yaku_details": yaku_details,
        "dora_breakdown": dora_breakdown,
        "fu_details": fu_details,
        "cost": {key: value for key, value in cost.items() if isinstance(value, (int, float))},
        "winner_is_dealer": config.is_dealer,
        "win_method": payload["win_method"],
        "honba": int(payload.get("honba", 0)),
        "kyotaku": int(payload.get("kyotaku", 0)),
    }


def calculate_hand_value_json(payload_json: str):
    return calculate_hand_value(json.loads(payload_json))


def validate_hand_input(payload):
    """旧版互換用。入力チェックのみを行う。"""
    error = _validate_payload(payload)
    return {"ok": error is None, "message": error or "入力内容に問題ありません。"}


def validate_hand_input_json(payload_json: str):
    return validate_hand_input(json.loads(payload_json))
