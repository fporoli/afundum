import { useEffect, useRef, useState } from 'react';
import { Autocomplete, TextField, type TextFieldProps } from '@mui/material';
import { onlyCity, type Place } from '@apensum/shared/postcodes';
import { apiRequest } from './apiRequest';
import { useFormatPlace } from './useFormatPlace';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
/** How long typing pauses before the places are asked for. */
const PAUSE_MS = 200;

const answers = new Map<string, Place[]>();

/** The places for what was typed; none when they cannot be had (the entry is a plain text field then). */
async function loadPlaces(country: string, zip: string, q: string): Promise<Place[]> {
  const query = new URLSearchParams({ country, zip, q }).toString();
  const known = answers.get(query);
  if (known) return known;
  const r = await apiRequest<{ places?: Place[] }>(`${API}/postcodes?${query}`);
  if (!r.ok) return [];
  const places = r.data.places ?? [];
  answers.set(query, places);
  return places;
}

export interface PlacePatch { zip?: string; city?: string }

export type PlaceFieldProps = Omit<TextFieldProps, 'value' | 'onChange' | 'select' | 'multiline'> & {
  /** Which of the two this entry is. */
  part: 'zip' | 'city';
  zip: string;
  city: string;
  /** The address's country; empty: the organization's. */
  country?: string;
  /** What changes, one or both: to be put into the address at once. */
  onChange: (patch: PlacePatch) => void;
};

/**
 * An address's postcode or place (docs/dev/FEATURES.md "Addresses"), in a TextField's place and with its props: suggests
 * places while typing, and choosing one sets both. A postcode with a single place sets it when the place is empty (or
 * was set so before). Anything may be typed: the lists do not know every postcode, nor every country.
 */
export function PlaceField({ part, zip, city, country, onChange, sx, fullWidth, disabled, inputProps, autoComplete, ...field }: PlaceFieldProps) {
  const { country: home } = useFormatPlace();
  const [options, setOptions] = useState<Place[]>([]);
  // The address as it is when an answer arrives, not when it was asked for.
  const latest = useRef({ zip, city, onChange });
  latest.current = { zip, city, onChange };
  const setByUs = useRef<string | null>(null);
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { asked.current++; clearTimeout(timer.current); }, []);

  function ask(typed: PlacePatch, pause: number) {
    const call = ++asked.current;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void loadPlaces((country || home).toUpperCase(), typed.zip?.trim() ?? '', typed.city?.trim() ?? '').then((places) => {
        if (call !== asked.current) return;
        const now = latest.current;
        const only = part === 'zip' ? onlyCity(places, typed.zip ?? '') : null;
        const free = !now.city.trim() || now.city === setByUs.current;
        if (only && free) {
          setByUs.current = only;
          setOptions([]);
          if (now.city !== only) now.onChange({ city: only });
        } else {
          // Nothing to suggest when the only place is the one that is there.
          setOptions(places.length === 1 && places[0].zip === now.zip && places[0].city === now.city ? [] : places);
        }
      });
    }, pause);
  }

  return (
    <Autocomplete<Place, false, true, true>
      freeSolo
      disableClearable
      disabled={disabled}
      fullWidth={fullWidth}
      sx={sx}
      options={options}
      filterOptions={(x) => x}
      getOptionLabel={(o) => (typeof o === 'string' ? o : `${o.zip} ${o.city}`)}
      getOptionKey={(o) => (typeof o === 'string' ? o : `${o.zip} ${o.city}`)}
      value={null as unknown as Place}
      inputValue={part === 'zip' ? zip : city}
      onInputChange={(_, text, reason) => {
        if (reason !== 'input') return;
        onChange({ [part]: text });
        ask(part === 'zip' ? { zip: text } : { zip, city: text }, PAUSE_MS);
      }}
      onChange={(_, chosen) => {
        if (!chosen || typeof chosen === 'string') return;
        asked.current++;
        clearTimeout(timer.current);
        setByUs.current = chosen.city;
        setOptions([]);
        onChange({ zip: chosen.zip, city: chosen.city });
      }}
      onFocus={() => { if (part === 'city' && zip.trim() && !city.trim()) ask({ zip }, 0); }}
      onBlur={() => setOptions([])}
      openOnFocus
      // Wider than a postcode's entry.
      slotProps={{ popper: { placement: 'bottom-start', sx: { minWidth: 260 } } }}
      renderInput={(params) => (
        <TextField {...params} {...field}
          inputProps={{ ...params.inputProps, ...inputProps, ...(autoComplete ? { autoComplete } : {}) }} />
      )}
    />
  );
}
