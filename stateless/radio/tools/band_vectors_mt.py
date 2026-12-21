"""Regenerates radio/band_vectors.json: want_config FromRadio streams serialized by the official
Meshtastic protobufs (pip install meshtastic==2.7.11), plus slot -> frequency vectors.
The frequency vectors are computed here INDEPENDENTLY of radio/mt-band.js with the firmware
formula (meshtastic/firmware develop @ 6aba010c RadioInterface.cpp: slots = round((end-start+spacing)/
(spacing+2*padding+bw)), slot = channel_num or djb2(primary name or preset name) % slots + 1,
f = start + bw/2 + padding + (slot-1)*width; override_frequency wins; + frequency_offset)."""
import json, sys
from meshtastic.protobuf import mesh_pb2, config_pb2, channel_pb2
LC = config_pb2.Config.LoRaConfig
BW = {"LONG_FAST": 250, "LONG_SLOW": 125, "MEDIUM_SLOW": 250, "MEDIUM_FAST": 250, "SHORT_SLOW": 250, "SHORT_FAST": 250,
      "LONG_MODERATE": 125, "SHORT_TURBO": 500, "LONG_TURBO": 500, "MEDIUM_TURBO": 500}
DISPLAY = {"LONG_FAST": "LongFast", "LONG_SLOW": "LongSlow", "MEDIUM_SLOW": "MediumSlow", "MEDIUM_FAST": "MediumFast", "SHORT_SLOW": "ShortSlow",
           "SHORT_FAST": "ShortFast", "LONG_MODERATE": "LongMod", "SHORT_TURBO": "ShortTurbo", "LONG_TURBO": "LongTurbo", "MEDIUM_TURBO": "MediumTurbo"}

def djb2(s):
    h = 5381
    for c in s.encode():
        h = (h * 33 + c) & 0xFFFFFFFF
    return h

def us(preset, name="", channel_num=0, override=0.0, offset=0.0):
    bw = BW[preset] / 1000; n = round(26.0 / bw)
    slot = channel_num if 0 < channel_num <= n else djb2(name or DISPLAY[preset]) % n + 1
    f = override if override else 902.0 + bw / 2 + (slot - 1) * bw
    return {"slots": n, "slot": None if override else slot, "mhz": round(f + offset, 6)}

def stream(lora, channels, node=0x1234ABCD):
    out = []
    fr = mesh_pb2.FromRadio(id=1); fr.my_info.my_node_num = node; out.append(fr)
    fr = mesh_pb2.FromRadio(id=2); fr.config.device.role = config_pb2.Config.DeviceConfig.Role.Value("CLIENT"); out.append(fr)
    fr = mesh_pb2.FromRadio(id=3); fr.config.lora.CopyFrom(lora); out.append(fr)
    for i, (name, role) in enumerate(channels):
        fr = mesh_pb2.FromRadio(id=4 + i); fr.channel.index = i; fr.channel.role = channel_pb2.Channel.Role.Value(role)
        fr.channel.settings.name = name; fr.channel.settings.psk = b"\x01"; out.append(fr)
    fr = mesh_pb2.FromRadio(id=20); fr.config_complete_id = 0x5EED; out.append(fr)
    return [m.SerializeToString().hex() for m in out]

def lora(**kw):
    c = LC(use_preset=True, region=LC.RegionCode.Value("US"), hop_limit=3, tx_enabled=True, tx_power=30)
    for k, v in kw.items():
        setattr(c, k, LC.ModemPreset.Value(v) if k == "modem_preset" else v)
    return c

streams = {
  "us_longturbo_default": {"stream": stream(lora(modem_preset="LONG_TURBO"), [("", "PRIMARY"), ("lweb", "SECONDARY")]), "expect": us("LONG_TURBO")},
  "us_longfast_default": {"stream": stream(lora(modem_preset="LONG_FAST"), [("", "PRIMARY")]), "expect": us("LONG_FAST")},
  "us_mediumfast_named": {"stream": stream(lora(modem_preset="MEDIUM_FAST"), [("MediumFast", "PRIMARY")]), "expect": us("MEDIUM_FAST", "MediumFast")},
  "us_longfast_private_name": {"stream": stream(lora(modem_preset="LONG_FAST"), [("SoCalMesh", "PRIMARY")]), "expect": us("LONG_FAST", "SoCalMesh")},
  "us_longturbo_channel_num_14": {"stream": stream(lora(modem_preset="LONG_TURBO", channel_num=14), [("SoCal", "PRIMARY")]), "expect": us("LONG_TURBO", "SoCal", 14)},
  "us_override_offset": {"stream": stream(lora(modem_preset="LONG_FAST", override_frequency=915.125, frequency_offset=0.0125), [("", "PRIMARY")]),
                          "expect": us("LONG_FAST", override=915.125, offset=0.0125)},
}
slots = {p: us(p) for p in BW}
slots["LONG_FAST_slot_20"] = us("LONG_FAST", channel_num=20)
slots["LONG_TURBO_slot_14"] = us("LONG_TURBO", channel_num=14)
slots["LONG_TURBO_slot_1"] = us("LONG_TURBO", channel_num=1)
slots["LONG_TURBO_slot_52"] = us("LONG_TURBO", channel_num=52)
json.dump({"schema": "lweb.band-vectors/1",
           "source": "FromRadio bytes: meshtastic 2.7.11 protobufs; frequencies: firmware formula re-implemented in radio/tools/band_vectors_mt.py (independent of radio/mt-band.js)",
           "known": {"US LongFast default slot 20": 906.875, "US LongTurbo slot 14 (SoCal)": 908.75},
           "streams": streams, "us_defaults": slots}, sys.stdout, indent=1)
