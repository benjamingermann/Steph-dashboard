// api/leer-factura.js
// Función serverless (Vercel) que lee una factura de proveedor (PDF o imagen)
// y devuelve sus datos en JSON usando Google Gemini.
//
// Requiere la variable de entorno GEMINI_API_KEY en Vercel
// (Settings → Environment Variables del proyecto steph-dashboard).
// Opcional: GEMINI_MODEL (por defecto "gemini-2.0-flash").
//
// La clave queda SOLO en el servidor: nunca se expone en el navegador.

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

const PROMPT = `Sos un asistente que lee facturas de proveedores argentinas (comprobantes A, B, C, remitos o tickets).
Extraé los datos del comprobante adjunto y devolvé SOLO un JSON con estos campos:
- fecha: fecha de emisión en formato AAAA-MM-DD. Si no la encontrás, "".
- proveedor: razón social de QUIEN EMITE la factura (el vendedor/proveedor), en MAYÚSCULAS.
- numero: número de comprobante tal como figura (ej "0001-00013554"). Si no hay, "".
- total: el importe TOTAL final a pagar, como número, sin símbolos ni separadores de miles, con punto decimal. Si hay IVA, usá el total CON IVA incluido.
- moneda: "ARS" o "USD".
- descripcion: muy breve (máx 40 caracteres), qué se compró (ej "Pintura", "Bulonería", "Chapa").
- categoria: uno de: materiales, mano_obra, equipos, subcontratos, otros. Elegí el que mejor describa el gasto.`;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método no permitido' });
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'Falta configurar GEMINI_API_KEY en Vercel.' });
    return;
  }
  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }
    const mimeType = body && body.mimeType;
    const data = body && body.data;
    if (!data || !mimeType) {
      res.status(400).json({ error: 'No se recibió el archivo.' });
      return;
    }

    const payload = {
      contents: [{
        parts: [
          { text: PROMPT },
          { inline_data: { mime_type: mimeType, data: data } }
        ]
      }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            fecha: { type: 'STRING' },
            proveedor: { type: 'STRING' },
            numero: { type: 'STRING' },
            total: { type: 'NUMBER' },
            moneda: { type: 'STRING' },
            descripcion: { type: 'STRING' },
            categoria: { type: 'STRING' }
          },
          required: ['total']
        }
      }
    };

    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(MODEL) + ':generateContent?key=' + encodeURIComponent(key);

    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!r.ok) {
      const t = await r.text();
      res.status(502).json({ error: 'Error de Gemini (' + r.status + ')', detail: t.slice(0, 300) });
      return;
    }

    const j = await r.json();
    const txt = j && j.candidates && j.candidates[0] &&
      j.candidates[0].content && j.candidates[0].content.parts &&
      j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text;

    if (!txt) {
      res.status(502).json({ error: 'Gemini no devolvió datos.', raw: JSON.stringify(j).slice(0, 300) });
      return;
    }

    let parsed;
    try { parsed = JSON.parse(txt); }
    catch (e) { res.status(502).json({ error: 'No se pudo interpretar la respuesta.', raw: txt.slice(0, 300) }); return; }

    res.status(200).json(parsed);
  } catch (e) {
    res.status(500).json({ error: 'Error interno: ' + (e && e.message ? e.message : String(e)) });
  }
};
