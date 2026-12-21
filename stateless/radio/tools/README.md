Regenerates `radio/path_vectors.json` (path-record codec, MeshCore and Meshtastic ingest vectors):

```sh
git clone https://github.com/meshcore-dev/meshcore.js /tmp/mcjs     # meshcore.js 1.15.1 used for the committed vectors
pip install meshtastic                                              # meshtastic 2.7.11 protobufs used for the committed vectors
node path_vectors_mc.mjs > /tmp/mc_path.json
node path_vectors_codec.mjs > /tmp/codec_path.json
python path_vectors_mt.py /tmp/codec_path.json /tmp/mc_path.json > ../path_vectors.json
```

`path_vectors_mt.py` also re-decodes every codec record with an independent Python reader and
fails if any field differs. Node ids in the synthetic packets are real SoCal snapshot nodes so the
map can resolve them; the packets themselves are synthetic (no radio was involved).
