import { motion, useInView, useReducedMotion } from 'framer-motion';
import { useRef } from 'react';

export default function AnimatedSection(props) {
    const reduced = useReducedMotion();
    if (reduced || typeof IntersectionObserver !== 'function') {
        return <div className={props.className}>{props.children}</div>;
    }
    return <Reveal {...props} />;
}

function Reveal({ children, className = '', delay = 0, direction = 'up' }) {
    const ref = useRef(null);
    const isInView = useInView(ref, { once: true, margin: '-80px' });

    const directions = {
        fade: { y: 0, x: 0 },
        up: { y: 40, x: 0 },
        down: { y: -40, x: 0 },
        left: { y: 0, x: 40 },
        right: { y: 0, x: -40 },
    };

    const d = directions[direction] || directions.up;

    return (
        <motion.div
            ref={ref}
            className={className}
            initial={{ opacity: 0, y: d.y, x: d.x }}
            animate={isInView ? { opacity: 1, y: 0, x: 0 } : {}}
            transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
        >
            {children}
        </motion.div>
    );
}
