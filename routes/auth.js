const express = require('express');

const jwt = require('jsonwebtoken');

const { body, validationResult } = require('express-validator');

const User = require('../models/User');

const { protect } = require('../middleware/auth');



const router = express.Router();



// Generate JWT Token

const generateToken = (id) => {

  return jwt.sign({ id }, process.env.JWT_SECRET, {

    expiresIn: process.env.JWT_EXPIRE || '7d'

  });

};



// @desc    Register user

// @route   POST /api/auth/register

// @access  Public (but should be restricted in production)

router.post('/register', [

  body('name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),

  body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),

  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),

  body('role').optional().isIn(['admin', 'user', 'viewer']).withMessage('Invalid role')

], async (req, res) => {

  try {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

      return res.status(400).json({

        success: false,

        message: 'Validation errors',

        errors: errors.array()

      });

    }



    const { name, email, password, role = 'user', region = 'global' } = req.body;



    // Check if user exists

    const existingUser = await User.findOne({ email });

    if (existingUser) {

      return res.status(400).json({

        success: false,

        message: 'User already exists with this email'

      });

    }



    // Create user

    const user = await User.create({

      name,

      email,

      password,

      role,

      region

    });



    // Generate token

    const token = generateToken(user._id);



    res.status(201).json({

      success: true,

      token,

      user: {

        id: user._id,

        name: user.name,

        email: user.email,

        role: user.role,

        region: user.region,

        permissions: user.permissions

      }

    });

  } catch (error) {

    console.error('Registration error:', error);

    res.status(500).json({

      success: false,

      message: 'Server error during registration'

    });

  }

});



// @desc    Login user

// @route   POST /api/auth/login

// @access  Public

router.post('/login', [

  body('email').isEmail().normalizeEmail().withMessage('Please provide a valid email'),

  body('password').exists().withMessage('Password is required')

], async (req, res) => {

  try {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

      return res.status(400).json({

        success: false,

        message: 'Validation errors',

        errors: errors.array()

      });

    }



    const { email, password } = req.body;



    // Check for user

    const user = await User.findOne({ email }).select('+password');

    if (!user) {

      return res.status(401).json({

        success: false,

        message: 'Invalid credentials'

      });

    }



    // Check if user is active

    if (!user.isActive) {

      return res.status(401).json({

        success: false,

        message: 'Account is deactivated'

      });

    }



    // Check password

    const isMatch = await user.matchPassword(password);

    if (!isMatch) {

      return res.status(401).json({

        success: false,

        message: 'Invalid credentials'

      });

    }



    // Update last login

    await user.updateLastLogin();



    // Generate token

    const token = generateToken(user._id);



    res.json({

      success: true,

      token,

      user: {

        id: user._id,

        name: user.name,

        email: user.email,

        role: user.role,

        region: user.region,

        permissions: user.permissions,

        lastLogin: user.lastLogin

      }

    });

  } catch (error) {

    console.error('Login error:', error);

    res.status(500).json({

      success: false,

      message: 'Server error during login'

    });

  }

});



// @desc    Get current user

// @route   GET /api/auth/me

// @access  Private

router.get('/me', protect, async (req, res) => {

  try {

    const user = await User.findById(req.user.id);

    res.json({

      success: true,

      user: {

        id: user._id,

        name: user.name,

        email: user.email,

        role: user.role,

        region: user.region,

        permissions: user.permissions,

        lastLogin: user.lastLogin,

        createdAt: user.createdAt

      }

    });

  } catch (error) {

    console.error('Get user error:', error);

    res.status(500).json({

      success: false,

      message: 'Server error'

    });

  }

});



// @desc    Update user profile

// @route   PUT /api/auth/profile

// @access  Private

router.put('/profile', protect, [

  body('name').optional().trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),

  body('email').optional().isEmail().normalizeEmail().withMessage('Please provide a valid email')

], async (req, res) => {

  try {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

      return res.status(400).json({

        success: false,

        message: 'Validation errors',

        errors: errors.array()

      });

    }



    const { name, email } = req.body;

    const updateData = {};



    if (name) updateData.name = name;

    if (email) {

      // Check if email is already taken by another user

      const existingUser = await User.findOne({ email, _id: { $ne: req.user.id } });

      if (existingUser) {

        return res.status(400).json({

          success: false,

          message: 'Email is already taken'

        });

      }

      updateData.email = email;

    }



    const user = await User.findByIdAndUpdate(

      req.user.id,

      updateData,

      { new: true, runValidators: true }

    );



    res.json({

      success: true,

      user: {

        id: user._id,

        name: user.name,

        email: user.email,

        role: user.role,

        region: user.region,

        permissions: user.permissions

      }

    });

  } catch (error) {

    console.error('Update profile error:', error);

    res.status(500).json({

      success: false,

      message: 'Server error'

    });

  }

});



// @desc    Change password

// @route   PUT /api/auth/change-password

// @access  Private

router.put('/change-password', protect, [

  body('currentPassword').exists().withMessage('Current password is required'),

  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters')

], async (req, res) => {

  try {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

      return res.status(400).json({

        success: false,

        message: 'Validation errors',

        errors: errors.array()

      });

    }



    const { currentPassword, newPassword } = req.body;



    // Get user with password

    const user = await User.findById(req.user.id).select('+password');



    // Check current password

    const isMatch = await user.matchPassword(currentPassword);

    if (!isMatch) {

      return res.status(400).json({

        success: false,

        message: 'Current password is incorrect'

      });

    }



    // Update password

    user.password = newPassword;

    await user.save();



    res.json({

      success: true,

      message: 'Password updated successfully'

    });

  } catch (error) {

    console.error('Change password error:', error);

    res.status(500).json({

      success: false,

      message: 'Server error'

    });

  }

});



module.exports = router;
