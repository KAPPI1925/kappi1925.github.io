/* ============================================================
   RS/GIS PORTFOLIO — PARTICLE BACKGROUND EFFECTS
   Floating satellite data point particles on canvas
   ============================================================ */

class ParticleSystem {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) return;
    this.ctx = this.canvas.getContext('2d');
    this.particles = [];
    this.mouse = { x: 0, y: 0 };
    this.animationId = null;
    this.isDark = true;
    this.maxParticles = 80;
    this.connectionDistance = 120;
    this.particleSpeed = 0.3;

    this.visible = true;
    this.init();
    this.bindEvents();
    this.start();
  }

  // run only while the hero is on screen and the tab is visible
  start() {
    if (this.animationId || !this.visible || document.hidden) return;
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  init() {
    this.resize();
    this.createParticles();

    // Watch for theme changes
    const observer = new MutationObserver(() => {
      this.isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
  }

  resize() {
    const parent = this.canvas.parentElement;
    this.canvas.width = parent.offsetWidth;
    this.canvas.height = parent.offsetHeight;
  }

  createParticles() {
    this.particles = [];
    const count = Math.min(this.maxParticles, Math.floor((this.canvas.width * this.canvas.height) / 15000));
    for (let i = 0; i < count; i++) {
      this.particles.push(this.createParticle());
    }
  }

  createParticle() {
    return {
      x: Math.random() * this.canvas.width,
      y: Math.random() * this.canvas.height,
      vx: (Math.random() - 0.5) * this.particleSpeed,
      vy: (Math.random() - 0.5) * this.particleSpeed,
      radius: Math.random() * 2 + 0.5,
      opacity: Math.random() * 0.5 + 0.1,
      pulseSpeed: Math.random() * 0.02 + 0.005,
      pulseOffset: Math.random() * Math.PI * 2,
      type: Math.random() > 0.85 ? 'satellite' : 'dot'
    };
  }

  bindEvents() {
    let rt = 0;
    window.addEventListener('resize', () => {
      clearTimeout(rt);
      rt = setTimeout(() => { this.resize(); this.createParticles(); }, 200);
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(es => {
        this.visible = es[es.length - 1].isIntersecting;
        if (this.visible) this.start();
      }).observe(this.canvas);
    }
    document.addEventListener('visibilitychange', () => this.start());

    // Track mouse for parallax effect
    if (this.canvas.parentElement) {
      this.canvas.parentElement.addEventListener('mousemove', (e) => {
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.mouse.x = e.clientX - rect.left;
        this.mouse.y = e.clientY - rect.top;
      });
    }
  }

  update() {
    this.particles.forEach(p => {
      // Mouse influence (subtle parallax)
      const dx = this.mouse.x - p.x;
      const dy = this.mouse.y - p.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 200) {
        const force = (200 - dist) / 200 * 0.01;
        p.vx += dx * force;
        p.vy += dy * force;
      }

      // Damping
      p.vx *= 0.99;
      p.vy *= 0.99;

      // Speed limit
      const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (speed > 1.5) {
        p.vx = (p.vx / speed) * 1.5;
        p.vy = (p.vy / speed) * 1.5;
      }

      // Minimum speed
      if (speed < 0.1) {
        p.vx += (Math.random() - 0.5) * 0.05;
        p.vy += (Math.random() - 0.5) * 0.05;
      }

      p.x += p.vx;
      p.y += p.vy;

      // Wrap around
      if (p.x < -10) p.x = this.canvas.width + 10;
      if (p.x > this.canvas.width + 10) p.x = -10;
      if (p.y < -10) p.y = this.canvas.height + 10;
      if (p.y > this.canvas.height + 10) p.y = -10;
    });
  }

  draw() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    const time = Date.now() * 0.001;
    const primaryColor = this.isDark ? '0, 180, 216' : '2, 132, 199';
    const secondaryColor = this.isDark ? '6, 214, 160' : '5, 150, 105';

    // Draw connections: one path per opacity step instead of one draw call per line
    const BUCKETS = 5, maxD2 = this.connectionDistance * this.connectionDistance;
    const paths = Array.from({ length: BUCKETS }, () => new Path2D());
    const P = this.particles;
    for (let i = 0; i < P.length; i++) {
      for (let j = i + 1; j < P.length; j++) {
        const dx = P[i].x - P[j].x, dy = P[i].y - P[j].y;
        const d2 = dx * dx + dy * dy;
        if (d2 < maxD2) {
          const b = Math.min(BUCKETS - 1, Math.floor((1 - Math.sqrt(d2) / this.connectionDistance) * BUCKETS));
          paths[b].moveTo(P[i].x, P[i].y);
          paths[b].lineTo(P[j].x, P[j].y);
        }
      }
    }
    this.ctx.lineWidth = 0.5;
    paths.forEach((path, b) => {
      this.ctx.strokeStyle = `rgba(${primaryColor}, ${(((b + 0.5) / BUCKETS) * 0.15).toFixed(3)})`;
      this.ctx.stroke(path);
    });

    // Draw particles
    this.particles.forEach(p => {
      const pulse = Math.sin(time * p.pulseSpeed * 60 + p.pulseOffset) * 0.3 + 0.7;
      const alpha = p.opacity * pulse;
      const color = p.type === 'satellite' ? secondaryColor : primaryColor;

      // Glow
      this.ctx.beginPath();
      this.ctx.arc(p.x, p.y, p.radius * 3, 0, Math.PI * 2);
      this.ctx.fillStyle = `rgba(${color}, ${alpha * 0.15})`;
      this.ctx.fill();

      // Core
      this.ctx.beginPath();
      if (p.type === 'satellite') {
        // Draw a small diamond shape for satellites
        const size = p.radius * 1.5;
        this.ctx.moveTo(p.x, p.y - size);
        this.ctx.lineTo(p.x + size, p.y);
        this.ctx.lineTo(p.x, p.y + size);
        this.ctx.lineTo(p.x - size, p.y);
        this.ctx.closePath();
        this.ctx.fillStyle = `rgba(${color}, ${alpha})`;
        this.ctx.fill();
      } else {
        this.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        this.ctx.fillStyle = `rgba(${color}, ${alpha})`;
        this.ctx.fill();
      }
    });
  }

  animate() {
    if (!this.visible || document.hidden) { this.animationId = null; return; }
    this.update();
    this.draw();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  destroy() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
  }
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  window.particleSystem = new ParticleSystem('particles-canvas');
});
