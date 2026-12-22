# Quillfold: a made-up app for the pictures

Quillfold is a small, invented React and Tailwind v4 app for booking a place on a craft class. Nothing in it is real. It exists so the README can show what Saer really prints, on files anyone may read. The slips in it are deliberate:

- `src/features/booking/BookingForm.tsx`: labels tied to nothing, a field that hides its focus outline, spacing and a corner written by hand, and a red that is already a token.
- `src/features/booking/Summary.tsx`: a purple one digit away from the brand colour, pale small print, an icon button with no name.
- `src/features/classes/ClassCard.tsx`: a photo with no alt text and a corner written by hand.
- `src/styles/globals.css`: the tokens, and an animation with no reduced-motion fallback.

It is the same app saer.app uses. To make the pictures again, see `scripts/pictures/make.sh`.
