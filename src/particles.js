(function () {
  const canvas = document.createElement('canvas');
  canvas.id = 'bgParticleCanvas';
  canvas.style.position = 'absolute';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.width = '100vw';
  canvas.style.height = '100vh';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '1';
  canvas.style.opacity = '0.75';
  document.body.prepend(canvas);

  const ctx = canvas.getContext('2d');
  let width = (canvas.width = window.innerWidth);
  let height = (canvas.height = window.innerHeight);

  window.addEventListener('resize', () => {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
    initParticles();
  });

  const mouse = { x: -1000, y: -1000, radius: 140 };
  window.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });
  window.addEventListener('mouseleave', () => {
    mouse.x = -1000;
    mouse.y = -1000;
  });

  let particles = [];
  const PARTICLE_COUNT = 90;

  class Star {
    constructor() {
      this.reset(true);
    }

    reset(initial = false) {
      this.x = Math.random() * width;
      this.y = initial ? Math.random() * height : height + 10;
      this.size = Math.random() * 2 + 0.8;
      this.speedX = (Math.random() - 0.5) * 0.3;
      this.speedY = -(Math.random() * 0.4 + 0.15);
      this.alpha = Math.random() * 0.6 + 0.2;
      this.twinkleSpeed = Math.random() * 0.02 + 0.005;
      this.twinkleDir = Math.random() > 0.5 ? 1 : -1;
      this.isSparkle = Math.random() > 0.85;
    }

    update() {
      this.x += this.speedX;
      this.y += this.speedY;

      // Twinkle effect
      this.alpha += this.twinkleSpeed * this.twinkleDir;
      if (this.alpha >= 0.9) {
        this.alpha = 0.9;
        this.twinkleDir = -1;
      } else if (this.alpha <= 0.15) {
        this.alpha = 0.15;
        this.twinkleDir = 1;
      }

      // Mouse gentle interaction
      const dx = mouse.x - this.x;
      const dy = mouse.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < mouse.radius) {
        const force = (1 - dist / mouse.radius) * 0.8;
        this.x -= (dx / dist) * force * 3;
        this.y -= (dy / dist) * force * 3;
      }

      if (this.y < -10 || this.x < -10 || this.x > width + 10) {
        this.reset();
      }
    }

    draw(isLight) {
      ctx.save();
      if (isLight) {
        ctx.fillStyle = `rgba(30, 41, 59, ${this.alpha * 0.35})`;
      } else {
        ctx.fillStyle = `rgba(255, 255, 255, ${this.alpha})`;
      }
      ctx.beginPath();

      if (this.isSparkle) {
        // Draw 4-point diamond sparkle star
        const s = this.size * 2;
        ctx.moveTo(this.x, this.y - s);
        ctx.lineTo(this.x + s * 0.3, this.y);
        ctx.lineTo(this.x, this.y + s);
        ctx.lineTo(this.x - s * 0.3, this.y);
        ctx.closePath();
      } else {
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
      }

      ctx.fill();
      ctx.restore();
    }
  }

  function initParticles() {
    particles = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      particles.push(new Star());
    }
  }

  function render() {
    ctx.clearRect(0, 0, width, height);
    const isLight = document.body.classList.contains('theme-light');

    // Draw connecting lines between closest stars
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 90) {
          const lineAlpha = (1 - dist / 90) * 0.08;
          if (isLight) {
            ctx.strokeStyle = `rgba(30, 41, 59, ${lineAlpha * 0.4})`;
          } else {
            ctx.strokeStyle = `rgba(255, 255, 255, ${lineAlpha})`;
          }
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.stroke();
        }
      }
    }

    // Update and draw particles
    for (const p of particles) {
      p.update();
      p.draw(isLight);
    }

    requestAnimationFrame(render);
  }

  initParticles();
  render();
})();
