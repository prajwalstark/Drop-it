// Eyes and mouths for the drops. Sizes are in em, and 1em is the drop's radius, so a face scales with its drop.
export function createFaces(layer) {
  const faces = new Map()

  function create(name) {
    const face = document.createElement('div')
    face.className = name === 'main' ? 'face' : 'face buddy'
    face.innerHTML = '<i class="eye"><i></i></i><i class="eye"><i></i></i><i class="mouth"></i>'
    layer.append(face)
    faces.set(name, face)
    return face
  }

  // drops: name -> { at: [x, y, radius], mood, look: [x, y] }
  return drops => {
    for (const [name, face] of faces) if (!drops.has(name)) { face.remove(); faces.delete(name) }
    for (const [name, { at: [x, y, radius], mood, look }] of drops) {
      const face = faces.get(name) ?? create(name)
      const dx = look[0] - x, dy = look[1] - y, far = Math.hypot(dx, dy) || 1
      const reach = Math.min(far / radius, 1) * .055
      face.style.fontSize = `${Math.max(radius, 0)}px`
      face.style.transform = `translate(${x}px, ${y}px)`
      face.style.setProperty('--look', `${dx / far * reach}em ${dy / far * reach}em`)
      if (face.dataset.mood !== mood) face.dataset.mood = mood
    }
  }
}
