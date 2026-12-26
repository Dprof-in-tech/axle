#!/bin/sh
# Compiles the circuit and runs a single-contributor trusted setup.
# Good enough for a demo only: a real deployment needs a multi-party ceremony.
set -eu
cd "$(dirname "$0")"
SNARKJS=../web/node_modules/.bin/snarkjs
OUT=../web/public/zk
mkdir -p build "$OUT"

circom adult.circom --r1cs --wasm -l ../web/node_modules -o build
$SNARKJS powersoftau new bn128 14 build/pot_0.ptau
$SNARKJS powersoftau contribute build/pot_0.ptau build/pot_1.ptau --name=demo -e="$(openssl rand -hex 32)"
$SNARKJS powersoftau prepare phase2 build/pot_1.ptau build/pot_final.ptau
$SNARKJS groth16 setup build/adult.r1cs build/pot_final.ptau build/adult_0.zkey
$SNARKJS zkey contribute build/adult_0.zkey "$OUT/adult.zkey" --name=demo -e="$(openssl rand -hex 32)"
$SNARKJS zkey export verificationkey "$OUT/adult.zkey" verification_key.json
cp build/adult_js/adult.wasm "$OUT/adult.wasm"
