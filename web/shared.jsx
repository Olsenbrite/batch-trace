export const KINDS = { lot: 'Supplier lot', mix: 'Mix', finished: 'Finished batch' };

export const kg = (grams) => `${(grams / 1000).toLocaleString('en-GB', { maximumFractionDigits: 3 })} kg`;

export const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export const showDate = (date) => new Date(date).toLocaleDateString('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

export async function api(path, options) {
  const response = await fetch(`/api/${path}`, options).catch(() => {
    throw new Error('The server did not answer. Check that it is running, then try again.');
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
