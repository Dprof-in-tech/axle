pragma circom 2.1.6;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/eddsaposeidon.circom";

// Proves: "An issuer signed a document that carries my date of birth, and
// that date is at least 18 years before today."
// The date of birth, the document number and the signature stay private. The
// issuer's public key is public, so the verifier can decide whom it trusts.
//
// Dates are day numbers. `today` counts from 1970-01-01. `dob` is shifted by
// DOB_OFFSET days so that births before 1970 are not negative.
template Adult() {
    var DOB_OFFSET = 40000;
    var ADULT_DAYS = 6575; // 18 years

    signal input today;      // public
    signal input wallet;     // public: ties the proof to one wallet
    signal input issuerAx;   // public: issuer's EdDSA key (Baby Jubjub)
    signal input issuerAy;   // public
    signal input dob;        // private
    signal input document;   // private: the document number, as a field element
    signal input R8x;        // private: the issuer's signature
    signal input R8y;
    signal input S;

    component dobBits = Num2Bits(17);
    dobBits.in <== dob;
    component todayBits = Num2Bits(17);
    todayBits.in <== today;

    // What the issuer signed.
    component message = Poseidon(2);
    message.inputs[0] <== dob;
    message.inputs[1] <== document;

    component signature = EdDSAPoseidonVerifier();
    signature.enabled <== 1;
    signature.Ax <== issuerAx;
    signature.Ay <== issuerAy;
    signature.R8x <== R8x;
    signature.R8y <== R8y;
    signature.S <== S;
    signature.M <== message.out;

    component adult = LessEqThan(18);
    adult.in[0] <== dob + ADULT_DAYS;
    adult.in[1] <== today + DOB_OFFSET;
    adult.out === 1;

    // Without a constraint the wallet would not be bound into the proof.
    signal walletSquared;
    walletSquared <== wallet * wallet;
}

component main {public [today, wallet, issuerAx, issuerAy]} = Adult();
